import { ChapterCompanionSchema, type ChapterCompanion } from '@bible/shared';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';

import { getConfig } from '../config.js';

/**
 * Thin wrapper over the Responses API.
 *
 * Two decisions worth knowing about:
 *
 * 1. **Structured Outputs, not JSON-mode-and-hope.** The schema is enforced by
 *    the API, so we never hand-parse a model's idea of JSON. Shape is therefore
 *    guaranteed before our validator ever runs, which lets the validator worry
 *    only about meaning — whether the verse ranges are *right* — rather than
 *    whether the payload is well-formed.
 *
 * 2. **Repairs continue the conversation.** When validation fails we send only
 *    the correction, referencing the previous response by id, instead of
 *    resending the whole chapter and prompt stack. The model keeps its own
 *    prior output in context, so a repair costs a fraction of a fresh
 *    generation and preserves the wording that was already good.
 */

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  /** Prompt tokens served from cache. Should approach the full prefix at scale. */
  cachedInputTokens: number;
  totalTokens: number;
}

export interface CompanionCallResult {
  companion: ChapterCompanion;
  usage: ModelUsage;
  model: string;
  /** Pass to a follow-up call to continue this conversation. */
  responseId: string;
}

export class ModelRefusalError extends Error {
  constructor(refusal: string) {
    super(`The model declined to answer: ${refusal}`);
    this.name = 'ModelRefusalError';
  }
}

/**
 * Billing failure. Separate from other 429s on purpose.
 *
 * A rate limit is transient and worth retrying; an empty balance is not, and
 * retrying it with exponential backoff just turns an instant, actionable error
 * into a ten-minute wait that ends in the same place.
 */
export class InsufficientCreditsError extends Error {
  constructor(detail: string) {
    super(
      `The OpenAI account has no credits. ${detail}\n` +
        'Add credits at https://platform.openai.com/settings/organization/billing\n' +
        'If you just added them, check they went to the same organization AND project ' +
        'the API key belongs to — a project key is scoped, and a project can have its ' +
        'own budget limit set to zero.',
    );
    this.name = 'InsufficientCreditsError';
  }
}

/** True for failures where trying again cannot possibly help. */
function isPermanentFailure(error: unknown): boolean {
  const status = (error as { status?: number }).status;
  return status === 401 || status === 403 || status === 404 || status === 400;
}

function isCreditsExhausted(error: unknown): boolean {
  const status = (error as { status?: number }).status;
  if (status !== 429) return false;

  const code = String((error as { code?: string }).code ?? '');
  const message = String((error as { message?: string }).message ?? '');
  return /quota|billing|credit/i.test(`${code} ${message}`);
}

export interface GenerateInput {
  systemPrompt: string;
  developerPrompt: string;
  userPrompt: string;
}

export interface RepairInput {
  previousResponseId: string;
  instructions: string;
}

/**
 * What the generation pipeline actually needs from a model.
 *
 * The pipeline depends on this rather than on the OpenAI class so the
 * validate-and-repair loop can be tested without a network call or an API key —
 * that loop is the part most likely to break and the part it would be most
 * expensive to verify by hand.
 */
export interface CompanionModel {
  readonly model: string;
  generate(input: GenerateInput): Promise<CompanionCallResult>;
  repair(input: RepairInput): Promise<CompanionCallResult>;
}

export class CompanionModelClient implements CompanionModel {
  readonly #client: OpenAI;
  readonly #model: string;

  constructor(client?: OpenAI, model?: string) {
    const config = getConfig();
    this.#model = model ?? config.OPENAI_MODEL;

    if (!client && !config.OPENAI_API_KEY) {
      throw new Error(
        'OPENAI_API_KEY is not set, so companions cannot be generated. ' +
          'Copy .env.example to .env and add your key. ' +
          '(Reading already-generated companions does not require one.)',
      );
    }

    this.#client =
      client ??
      new OpenAI({
        apiKey: config.OPENAI_API_KEY,
        timeout: config.OPENAI_TIMEOUT_MS,
        // Retries are handled in #call, not here. The SDK retries every 429
        // identically, which means an empty account balance gets three rounds of
        // exponential backoff before reporting a problem that was never going to
        // resolve itself.
        maxRetries: 0,
      });
  }

  get model(): string {
    return this.#model;
  }

  /**
   * Retries only what is worth retrying: transient rate limits, server errors,
   * and network blips. Everything else fails immediately with its real cause.
   */
  async #call<T>(operation: () => Promise<T>): Promise<T> {
    const maxAttempts = 3;

    for (let attempt = 1; ; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        if (isCreditsExhausted(error)) {
          throw new InsufficientCreditsError(String((error as Error).message ?? ''));
        }
        if (isPermanentFailure(error) || attempt >= maxAttempts) throw error;

        await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
      }
    }
  }

  async generate(input: GenerateInput): Promise<CompanionCallResult> {
    return this.#call(() => this.#generateOnce(input));
  }

  async #generateOnce(input: GenerateInput): Promise<CompanionCallResult> {
    const response = await this.#client.responses.parse({
      model: this.#model,
      input: [
        { role: 'system', content: input.systemPrompt },
        { role: 'developer', content: input.developerPrompt },
        { role: 'user', content: input.userPrompt },
      ],
      text: { format: zodTextFormat(ChapterCompanionSchema, 'chapter_companion') },
    });

    return this.#unwrap(response);
  }

  async repair(input: RepairInput): Promise<CompanionCallResult> {
    return this.#call(() => this.#repairOnce(input));
  }

  async #repairOnce(input: RepairInput): Promise<CompanionCallResult> {
    const response = await this.#client.responses.parse({
      model: this.#model,
      previous_response_id: input.previousResponseId,
      input: [{ role: 'user', content: input.instructions }],
      text: { format: zodTextFormat(ChapterCompanionSchema, 'chapter_companion') },
    });

    return this.#unwrap(response);
  }

  #unwrap(response: {
    output_parsed: ChapterCompanion | null;
    output_text: string;
    id: string;
    model: string;
    usage?:
      | {
          input_tokens?: number;
          output_tokens?: number;
          total_tokens?: number;
          input_tokens_details?: { cached_tokens?: number } | null;
        }
      | null
      | undefined;
  }): CompanionCallResult {
    if (response.output_parsed === null) {
      throw new ModelRefusalError(response.output_text || 'no reason given');
    }

    return {
      companion: response.output_parsed,
      model: response.model,
      responseId: response.id,
      usage: {
        inputTokens: response.usage?.input_tokens ?? 0,
        outputTokens: response.usage?.output_tokens ?? 0,
        cachedInputTokens: response.usage?.input_tokens_details?.cached_tokens ?? 0,
        totalTokens: response.usage?.total_tokens ?? 0,
      },
    };
  }
}

/** Sums usage across the calls a single companion took, repairs included. */
export function addUsage(a: ModelUsage, b: ModelUsage): ModelUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

export const ZERO_USAGE: ModelUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  totalTokens: 0,
};
