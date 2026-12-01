/**
 * Model access for the style harness, real or mocked, behind one meter.
 *
 * MOCK MODE spends nothing. It exercises every step of the pipeline — outline,
 * generate, copy check, metrics, judge, report — with stand-in outputs, and it
 * meters each call as though it were real, using the actual prompt sizes, so a
 * mock run doubles as a cost estimate for the real one.
 *
 * Prices are per million tokens, USD, standard (non-batch) tier, as listed by
 * OpenAI in November 2026. Check https://openai.com/api/pricing/ before
 * trusting a projection; these drift.
 */

import { createHash } from 'node:crypto';

import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';

import { JudgeVerdictSchema, type JudgeVerdict } from './prompts.js';
import { METRIC_LABELS, METRIC_NAMES, styleDistance, zScores, type Metrics, type Profile } from './text.js';

interface Price {
  input: number;
  cachedInput: number;
  output: number;
}

const PRICES: Record<string, Price> = {
  'gpt-5.4': { input: 2.5, cachedInput: 0.25, output: 15 },
  'gpt-5.4-mini': { input: 0.75, cachedInput: 0.075, output: 4.5 },
  'gpt-5.4-nano': { input: 0.2, cachedInput: 0.02, output: 1.25 },
};

function priceFor(model: string): { price: Price; known: boolean } {
  const exact = PRICES[model];
  if (exact) return { price: exact, known: true };
  // Dated snapshots ("gpt-5.4-2026-03-05") price like their alias.
  const alias = Object.keys(PRICES)
    .sort((a, b) => b.length - a.length)
    .find((name) => model.startsWith(`${name}-2`));
  if (alias) return { price: PRICES[alias] as Price, known: true };
  return { price: PRICES['gpt-5.4'] as Price, known: false };
}

export interface Usage {
  input: number;
  cachedInput: number;
  output: number;
}

/** Rough token count. Close enough for a budget; real runs use the API's own numbers. */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

export class Meter {
  readonly #byModel = new Map<string, Usage & { calls: number }>();

  add(model: string, usage: Usage): void {
    const row = this.#byModel.get(model) ?? { input: 0, cachedInput: 0, output: 0, calls: 0 };
    row.input += usage.input;
    row.cachedInput += usage.cachedInput;
    row.output += usage.output;
    row.calls += 1;
    this.#byModel.set(model, row);
  }

  totalUsd(): number {
    let total = 0;
    for (const [model, u] of this.#byModel) {
      const { price } = priceFor(model);
      total += ((u.input - u.cachedInput) * price.input + u.cachedInput * price.cachedInput + u.output * price.output) / 1e6;
    }
    return total;
  }

  report(): string {
    const lines: string[] = [];
    for (const [model, u] of this.#byModel) {
      const { price, known } = priceFor(model);
      const usd =
        ((u.input - u.cachedInput) * price.input + u.cachedInput * price.cachedInput + u.output * price.output) / 1e6;
      lines.push(
        `  ${model.padEnd(16)} ${String(u.calls).padStart(3)} calls  ` +
          `in ${u.input.toLocaleString().padStart(9)} (cached ${u.cachedInput.toLocaleString()})  ` +
          `out ${u.output.toLocaleString().padStart(8)}  $${usd.toFixed(3)}` +
          (known ? '' : '  (price unknown, assumed gpt-5.4 rates)'),
      );
    }
    lines.push(`  ${'TOTAL'.padEnd(16)} $${this.totalUsd().toFixed(3)}`);
    return lines.join('\n');
  }
}

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export interface TextModel {
  readonly name: string;
  complete(instructions: string, input: string, expectedOutputTokens: number): Promise<string>;
}

export interface JudgeModel {
  readonly name: string;
  judge(instructions: string, input: string, context: MockJudgeContext): Promise<JudgeVerdict>;
}

/** What the mock judge uses in place of reading: the free local metrics. */
export interface MockJudgeContext {
  candidateMetrics: Metrics;
  profile: Profile;
}

// ---------------------------------------------------------------------------
// Real
// ---------------------------------------------------------------------------

async function withRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const status = (error as { status?: number }).status ?? 0;
      const transient = status === 429 || status >= 500 || status === 0;
      if (!transient || attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
    }
  }
}

function usageOf(response: {
  usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } | null } | null;
}): Usage {
  return {
    input: response.usage?.input_tokens ?? 0,
    cachedInput: response.usage?.input_tokens_details?.cached_tokens ?? 0,
    output: response.usage?.output_tokens ?? 0,
  };
}

export class OpenAITextModel implements TextModel {
  readonly #client: OpenAI;
  readonly #meter: Meter;

  constructor(
    readonly name: string,
    client: OpenAI,
    meter: Meter,
  ) {
    this.#client = client;
    this.#meter = meter;
  }

  async complete(instructions: string, input: string): Promise<string> {
    const response = await withRetry(() =>
      this.#client.responses.create({ model: this.name, instructions, input }),
    );
    this.#meter.add(this.name, usageOf(response));
    return response.output_text.trim();
  }
}

export class OpenAIJudgeModel implements JudgeModel {
  readonly #client: OpenAI;
  readonly #meter: Meter;

  constructor(
    readonly name: string,
    client: OpenAI,
    meter: Meter,
  ) {
    this.#client = client;
    this.#meter = meter;
  }

  async judge(instructions: string, input: string): Promise<JudgeVerdict> {
    const response = await withRetry(() =>
      this.#client.responses.parse({
        model: this.name,
        instructions,
        input,
        text: { format: zodTextFormat(JudgeVerdictSchema, 'style_verdict') },
      }),
    );
    this.#meter.add(this.name, usageOf(response));
    if (!response.output_parsed) throw new Error(`Judge returned no verdict: ${response.output_text}`);
    return response.output_parsed;
  }
}

// ---------------------------------------------------------------------------
// Mock
// ---------------------------------------------------------------------------

/**
 * Meters as if real. The first call with a given instruction block pays full
 * input price; later ones count that block as cached, which is how prompt
 * caching treats a byte-identical prefix.
 */
function meterMock(meter: Meter, model: string, seen: Set<string>, instructions: string, input: string, out: number): void {
  const key = createHash('sha256').update(model).update(instructions).digest('hex');
  const instructionTokens = estimateTokens(instructions);
  const cached = seen.has(key) && instructionTokens >= 1024 ? instructionTokens : 0;
  seen.add(key);
  meter.add(model, { input: instructionTokens + estimateTokens(input), cachedInput: cached, output: out });
}

/**
 * A names-and-numbers skeleton of a segment: for each sentence, the proper
 * nouns and figures it mentions. Shaped like an outline, shares no phrasing.
 */
function mockOutline(segment: string): string {
  const COMMON = new Set(['The', 'A', 'An', 'And', 'But', 'So', 'Now', 'Then', 'Well', 'He', 'She', 'They', 'We', 'I', 'You', 'It', 'This', 'That', 'In', 'On', 'At', 'Of', 'Oh', 'Yes', 'No', 'Hey', 'What', 'Why', 'How', 'If', 'As', 'For', 'With', 'Meanwhile', 'However']);
  return segment
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => {
      const tokens = sentence.match(/\b([A-Z][a-z]+|\d[\d,]*)\b/g) ?? [];
      return [...new Set(tokens.filter((t) => !COMMON.has(t)))];
    })
    .filter((tokens) => tokens.length >= 2)
    .slice(0, 12)
    .map((tokens) => `- mentions: ${tokens.join(', ')}`)
    .join('\n');
}

export class MockTextModel implements TextModel {
  readonly #seen = new Set<string>();
  readonly #meter: Meter;

  constructor(
    readonly name: string,
    meter: Meter,
  ) {
    this.#meter = meter;
  }

  async complete(instructions: string, input: string, expectedOutputTokens: number): Promise<string> {
    meterMock(this.#meter, this.name, this.#seen, instructions, input, expectedOutputTokens);
    // A stand-in that keeps the pipeline honest: derived from the input, so
    // every downstream step has real text to chew on, and labelled so nobody
    // mistakes it for model output. It must never echo transcript prose — an
    // echo would (correctly) trip the copy detector on every segment.
    const tag = `[MOCK OUTPUT from ${this.name} — no API call was made]`;
    const segment = input.split('\nSEGMENT:\n')[1];
    if (segment !== undefined) return `${tag}\n\n${mockOutline(segment)}`;
    const bullets = input.split('\n').filter((line) => line.trim().startsWith('- '));
    return `${tag}\n\n${bullets.join('\n')}`;
  }
}

export class MockJudgeModel implements JudgeModel {
  readonly #seen = new Set<string>();
  readonly #meter: Meter;

  constructor(
    readonly name: string,
    meter: Meter,
  ) {
    this.#meter = meter;
  }

  async judge(instructions: string, input: string, context: MockJudgeContext): Promise<JudgeVerdict> {
    meterMock(this.#meter, this.name, this.#seen, instructions, input, 1600);

    // Scores derived from the free metrics, so the report has real numbers
    // that move when the text moves — but they measure surface statistics
    // only, and say so.
    const distance = styleDistance(context.candidateMetrics, context.profile);
    const score = Math.max(1, Math.min(10, Math.round(10 - 2 * distance)));
    const z = zScores(context.candidateMetrics, context.profile);
    const worst = [...METRIC_NAMES].sort((a, b) => Math.abs(z[b]) - Math.abs(z[a])).slice(0, 3);

    return {
      scores: { voice: score, humor: score, dialogue: score, rhythm: score, tonalControl: score, faithfulness: 7 },
      strengths: [],
      gaps: worst.map(
        (name) =>
          `[mock, from metrics] ${METRIC_LABELS[name]} is ${z[name] > 0 ? 'above' : 'below'} the reference ` +
          `by ${Math.abs(z[name]).toFixed(1)} standard deviations.`,
      ),
      verdict: '[MOCK verdict computed from local style metrics — no API call was made]',
    };
  }
}
