import {
  COMPANION_SCHEMA_VERSION,
  DEFAULT_TRANSLATION_ID,
  toRepairInstructions,
  validateChapterCompanion,
  type BookId,
  type StoredCompanion,
  type ValidationIssue,
} from '@bible/shared';

import { getConfig } from '../config.js';
import type { ChapterRepository } from '../scripture/chapterRepository.js';
import type { CompanionStore } from '../companions/store.js';
import { createChapterRepository, createCompanionStore } from '../storage.js';
import { buildRequest, type MemoryContext } from './buildRequest.js';
import {
  CompanionModelClient,
  ZERO_USAGE,
  addUsage,
  type CompanionModel,
  type ModelUsage,
} from './openaiClient.js';
import { ACTIVE_PROMPT_VERSION, fingerprintPrompt, getPromptVersion } from './prompts/registry.js';

/**
 * The generation pipeline.
 *
 *   cache lookup -> build request -> generate -> validate -> repair -> persist
 *
 * The repair step is what makes this trustworthy. Models write beautiful prose
 * and miscount verses; asking for a correction with the exact arithmetic error
 * spelled out ("verses 12-14 are not covered; section 4 should start at 12")
 * fixes it reliably, and costs a fraction of a fresh generation because the
 * conversation continues rather than restarting.
 *
 * Nothing that fails validation is ever persisted. A companion with a broken
 * verse range would send readers to the wrong Scripture, and a cached one would
 * keep doing it until someone noticed.
 */

/** Beyond this the model is not going to converge, and we are burning money. */
const MAX_REPAIR_ATTEMPTS = 2;

/**
 * Pipeline stages, reported so a waiting reader sees what is actually
 * happening rather than a spinner and a guess. These are the real steps — a
 * "fixing" message means the validator genuinely rejected something.
 */
export type GenerationStage = 'reading' | 'writing' | 'checking' | 'fixing' | 'saving';

export interface GenerateOptions {
  bookId: BookId;
  chapter: number;
  translationId?: string;
  memory?: MemoryContext;
  promptVersionLabel?: string;
  /** Regenerate even if a cached companion exists. */
  force?: boolean;
  onProgress?: (stage: GenerationStage) => void;
}

export interface GenerateResult {
  record: StoredCompanion;
  /** True when served from cache; no tokens were spent. */
  fromCache: boolean;
  usage: ModelUsage;
  /** How many repair round-trips were needed. Zero is the goal. */
  repairAttempts: number;
  /** Non-blocking issues on the accepted output. */
  warnings: ValidationIssue[];
  durationMs: number;
}

export class CompanionGenerationError extends Error {
  constructor(
    message: string,
    readonly issues: ValidationIssue[],
  ) {
    super(message);
    this.name = 'CompanionGenerationError';
  }
}

export interface CompanionServiceDeps {
  chapters?: ChapterRepository;
  store?: CompanionStore;
  client?: CompanionModel;
}

export class CompanionService {
  readonly #chapters: ChapterRepository;
  readonly #store: CompanionStore;
  #client: CompanionModel | undefined;

  constructor(deps: CompanionServiceDeps = {}) {
    // Atlas or filesystem, decided by configuration. Either way the store is
    // wrapped in the in-memory cache, so a chapter already opened is served
    // without a round trip and never re-requested from the model.
    this.#chapters = deps.chapters ?? createChapterRepository();
    this.#store = deps.store ?? createCompanionStore();
    this.#client = deps.client;
  }

  /** Created lazily so reading cached companions never needs an API key. */
  #getClient(): CompanionModel {
    this.#client ??= new CompanionModelClient();
    return this.#client;
  }

  /**
   * The model id for cache keys, resolved without constructing a client.
   * Cache lookups must not require generation credentials — see config.ts.
   */
  #modelName(): string {
    return this.#client?.model ?? getConfig().OPENAI_MODEL;
  }

  async generate(options: GenerateOptions): Promise<GenerateResult> {
    const startedAt = Date.now();
    const translationId = options.translationId ?? DEFAULT_TRANSLATION_ID;
    const promptVersion = getPromptVersion(options.promptVersionLabel ?? ACTIVE_PROMPT_VERSION);
    const promptFingerprint = fingerprintPrompt(promptVersion);

    const key = {
      bookId: options.bookId,
      chapter: options.chapter,
      translationId,
      promptFingerprint,
      model: '',
    };

    const cacheKey = { ...key, model: this.#modelName() };

    if (!options.force) {
      const cached = await this.#store.get(cacheKey);
      if (cached) {
        return {
          record: cached,
          fromCache: true,
          usage: ZERO_USAGE,
          repairAttempts: 0,
          warnings: [],
          durationMs: Date.now() - startedAt,
        };
      }
    }

    const report = options.onProgress ?? ((): void => {});

    // Only reached on a miss, so a cache hit costs neither an API key nor a
    // read of the chapter text.
    report('reading');
    const client = this.#getClient();
    const chapterText = await this.#chapters.getChapter(
      options.bookId,
      options.chapter,
      translationId,
    );

    const request = buildRequest({
      bookId: options.bookId,
      chapter: options.chapter,
      chapterText,
      ...(options.memory ? { memory: options.memory } : {}),
      ...(options.promptVersionLabel ? { promptVersionLabel: options.promptVersionLabel } : {}),
    });

    const validationContext = {
      bookId: options.bookId,
      chapter: options.chapter,
      translationId,
    };

    report('writing');
    let call = await client.generate({
      systemPrompt: request.systemPrompt,
      developerPrompt: request.developerPrompt,
      userPrompt: request.userPrompt,
    });
    let usage = call.usage;

    report('checking');
    let validation = validateChapterCompanion(call.companion, validationContext);
    let repairAttempts = 0;

    while (!validation.ok && repairAttempts < MAX_REPAIR_ATTEMPTS) {
      repairAttempts += 1;
      report('fixing');

      call = await client.repair({
        previousResponseId: call.responseId,
        instructions: toRepairInstructions(validation),
      });
      usage = addUsage(usage, call.usage);
      validation = validateChapterCompanion(call.companion, validationContext);
    }

    if (!validation.ok) {
      throw new CompanionGenerationError(
        `${options.bookId} ${options.chapter}: still invalid after ${repairAttempts} repair ` +
          `attempt(s). ${validation.errors.length} error(s) remain.`,
        validation.errors,
      );
    }

    report('saving');
    const record: StoredCompanion = {
      bookId: options.bookId,
      chapter: options.chapter,
      translationId,
      promptVersion: promptVersion.label,
      schemaVersion: COMPANION_SCHEMA_VERSION,
      model: call.model,
      generatedAt: new Date().toISOString(),
      companion: call.companion,
    };

    // Store under the model we ASKED for, not the one the API resolved it to.
    // "gpt-5.4" answers as "gpt-5.4-2026-03-05", and a lookup only ever knows
    // the configured alias — so keying writes on the resolved snapshot writes
    // every companion to an address no read can reach. The exact snapshot is
    // still recorded on the record itself, where it is useful for provenance
    // without being load-bearing.
    await this.#store.put(cacheKey, record);

    return {
      record,
      fromCache: false,
      usage,
      repairAttempts,
      warnings: validation.warnings,
      durationMs: Date.now() - startedAt,
    };
  }

  /** Cache-only read. Never spends tokens; used by the reader's hot path. */
  async getCached(
    bookId: BookId,
    chapter: number,
    translationId: string = DEFAULT_TRANSLATION_ID,
    model?: string,
  ): Promise<StoredCompanion | undefined> {
    const promptVersion = getPromptVersion(ACTIVE_PROMPT_VERSION);
    return this.#store.get({
      bookId,
      chapter,
      translationId,
      promptFingerprint: fingerprintPrompt(promptVersion),
      model: model ?? this.#modelName(),
    });
  }
}
