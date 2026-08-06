import type { BookId, ChapterCompanion, Chapter, StoredCompanion } from '@bible/shared';
import { describe, expect, it } from 'vitest';

import type { CompanionStore, CompanionKey } from '../companions/store.js';
import type { ChapterRepository } from '../scripture/chapterRepository.js';
import { CompanionGenerationError, CompanionService } from './generateCompanion.js';
import type {
  CompanionCallResult,
  CompanionModel,
  GenerateInput,
  RepairInput,
} from './openaiClient.js';

/**
 * These cover the validate-and-repair loop, which is the riskiest logic in the
 * service and the most expensive to check by hand — every real exercise of it
 * costs an API call and several minutes.
 */

const GENESIS_1_VERSES = 31;

const chapterFixture: Chapter = {
  translationId: 'web',
  bookId: 'genesis',
  bookName: 'Genesis',
  chapter: 1,
  verseCount: GENESIS_1_VERSES,
  verses: Array.from({ length: GENESIS_1_VERSES }, (_, i) => ({
    number: i + 1,
    text: `Verse ${i + 1} text.`,
  })),
};

const stubChapters: ChapterRepository = {
  getChapter: () => Promise.resolve(chapterFixture),
};

class MemoryStore implements CompanionStore {
  readonly records = new Map<string, StoredCompanion>();

  #key(key: CompanionKey): string {
    return `${key.promptFingerprint}/${key.model}/${key.translationId}/${key.bookId}/${key.chapter}`;
  }

  get(key: CompanionKey): Promise<StoredCompanion | undefined> {
    return Promise.resolve(this.records.get(this.#key(key)));
  }

  put(key: CompanionKey, record: StoredCompanion): Promise<void> {
    this.records.set(this.#key(key), record);
    return Promise.resolve();
  }
}

const BODY = 'A retelling long enough to clear the minimum body length that the validator checks for.';

function companionWith(sections: [number, number][]): ChapterCompanion {
  return {
    title: 'In the Beginning',
    hook: 'Everything starts here.',
    overview: 'The opening chapter.',
    recap: null,
    sections: sections.map(([startVerse, endVerse]) => ({
      startVerse,
      endVerse,
      heading: 'A scene',
      body: BODY,
      pace: 'measured' as const,
      quotes: [],
    })),
    characterIntros: [],
    locationIntros: [],
    objectIntros: [],
    keyVerses: [],
    debateNotes: [],
    crossReferences: [],
    timelineCandidates: [],
    sensitiveContent: { present: false, note: null },
    closing: 'More is coming.',
  };
}

/** Returns queued companions in order, recording how it was called. */
class StubModel implements CompanionModel {
  readonly model = 'stub-model-1';
  readonly generateCalls: GenerateInput[] = [];
  readonly repairCalls: RepairInput[] = [];
  #queue: ChapterCompanion[];

  constructor(queue: ChapterCompanion[]) {
    this.#queue = queue;
  }

  #next(): CompanionCallResult {
    const companion = this.#queue.shift();
    if (!companion) throw new Error('StubModel ran out of queued responses');
    return {
      companion,
      model: this.model,
      responseId: `resp_${this.#queue.length}`,
      usage: { inputTokens: 100, outputTokens: 50, cachedInputTokens: 0, totalTokens: 150 },
    };
  }

  generate(input: GenerateInput): Promise<CompanionCallResult> {
    this.generateCalls.push(input);
    return Promise.resolve(this.#next());
  }

  repair(input: RepairInput): Promise<CompanionCallResult> {
    this.repairCalls.push(input);
    return Promise.resolve(this.#next());
  }
}

const GENESIS: BookId = 'genesis';

function makeService(client: CompanionModel, store = new MemoryStore()) {
  return { service: new CompanionService({ chapters: stubChapters, store, client }), store };
}

describe('CompanionService', () => {
  it('accepts a valid companion on the first attempt', async () => {
    const client = new StubModel([companionWith([[1, 10], [11, 31]])]);
    const { service } = makeService(client);

    const result = await service.generate({ bookId: GENESIS, chapter: 1 });

    expect(result.repairAttempts).toBe(0);
    expect(result.fromCache).toBe(false);
    expect(client.repairCalls).toHaveLength(0);
    expect(result.record.companion.sections).toHaveLength(2);
  });

  it('tells the model the exact verse count so it can check its own work', async () => {
    const client = new StubModel([companionWith([[1, 31]])]);
    const { service } = makeService(client);

    await service.generate({ bookId: GENESIS, chapter: 1 });

    expect(client.generateCalls[0]?.userPrompt).toContain('Verse count: 31');
    expect(client.generateCalls[0]?.userPrompt).toContain('must end at verse 31');
  });

  it('repairs a gap in coverage and keeps the corrected result', async () => {
    const client = new StubModel([
      companionWith([[1, 10], [15, 31]]), // verses 11-14 missing
      companionWith([[1, 10], [11, 31]]),
    ]);
    const { service, store } = makeService(client);

    const result = await service.generate({ bookId: GENESIS, chapter: 1 });

    expect(result.repairAttempts).toBe(1);
    expect(client.repairCalls).toHaveLength(1);
    // The repair must name the precise problem, not ask for a vague retry.
    expect(client.repairCalls[0]?.instructions).toContain('Verses 11–14 are not covered');
    expect(client.repairCalls[0]?.previousResponseId).toBeTruthy();
    expect(result.record.companion.sections[1]?.startVerse).toBe(11);
    expect(store.records.size).toBe(1);
  });

  it('sums token usage across the original call and its repairs', async () => {
    const client = new StubModel([
      companionWith([[1, 20]]), // stops short
      companionWith([[1, 31]]),
    ]);
    const { service } = makeService(client);

    const result = await service.generate({ bookId: GENESIS, chapter: 1 });

    expect(result.usage.inputTokens).toBe(200);
    expect(result.usage.outputTokens).toBe(100);
  });

  it('gives up after the repair budget and never persists a broken companion', async () => {
    const broken = () => companionWith([[1, 10], [20, 31]]);
    const client = new StubModel([broken(), broken(), broken()]);
    const { service, store } = makeService(client);

    await expect(service.generate({ bookId: GENESIS, chapter: 1 })).rejects.toBeInstanceOf(
      CompanionGenerationError,
    );

    expect(client.repairCalls).toHaveLength(2);
    expect(store.records.size).toBe(0);
  });

  it('caches under the requested model even when the API resolves a snapshot id', async () => {
    // "gpt-5.4" comes back as "gpt-5.4-2026-03-05". A lookup only ever knows the
    // alias, so writing under the resolved id makes the entry unreachable.
    class SnapshotModel extends StubModel {
      override generate(input: GenerateInput): Promise<CompanionCallResult> {
        return super.generate(input).then((result) => ({
          ...result,
          model: `${this.model}-2026-03-05`,
        }));
      }
    }

    const client = new SnapshotModel([companionWith([[1, 31]])]);
    const { service } = makeService(client);

    await service.generate({ bookId: GENESIS, chapter: 1 });
    const second = await service.generate({ bookId: GENESIS, chapter: 1 });

    expect(second.fromCache, 'the second call must hit the cache').toBe(true);
    expect(client.generateCalls).toHaveLength(1);
    // Provenance is still recorded, just not used as the address.
    expect(second.record.model).toBe('stub-model-1-2026-03-05');
  });

  it('serves a cached companion without calling the model again', async () => {
    const client = new StubModel([companionWith([[1, 31]])]);
    const { service } = makeService(client);

    await service.generate({ bookId: GENESIS, chapter: 1 });
    const second = await service.generate({ bookId: GENESIS, chapter: 1 });

    expect(second.fromCache).toBe(true);
    expect(second.usage.totalTokens).toBe(0);
    expect(client.generateCalls).toHaveLength(1);
  });

  it('regenerates when forced', async () => {
    const client = new StubModel([companionWith([[1, 31]]), companionWith([[1, 31]])]);
    const { service } = makeService(client);

    await service.generate({ bookId: GENESIS, chapter: 1 });
    const second = await service.generate({ bookId: GENESIS, chapter: 1, force: true });

    expect(second.fromCache).toBe(false);
    expect(client.generateCalls).toHaveLength(2);
  });

  it('passes reader memory into the prompt so characters are not reintroduced', async () => {
    const client = new StubModel([companionWith([[1, 31]])]);
    const { service } = makeService(client);

    await service.generate({
      bookId: GENESIS,
      chapter: 1,
      memory: {
        priorChapters: [{ reference: 'Genesis 1', title: 'In the Beginning', oneLine: 'Creation.' }],
        knownCharacters: ['Adam', 'Eve'],
        knownLocations: ['Eden'],
      },
    });

    const prompt = client.generateCalls[0]?.userPrompt ?? '';
    expect(prompt).toContain('do not introduce again');
    expect(prompt).toContain('Adam, Eve');
    expect(prompt).toContain('Eden');
  });

  it('tells the model when the reader has no history yet', async () => {
    const client = new StubModel([companionWith([[1, 31]])]);
    const { service } = makeService(client);

    await service.generate({ bookId: GENESIS, chapter: 1 });

    expect(client.generateCalls[0]?.userPrompt).toContain('first chapter this reader has read');
  });
});
