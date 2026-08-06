import { BOOKS, getBook, type BookId } from '@bible/shared';

import type { CompanionService, GenerateOptions } from './generateCompanion.js';

/**
 * Serialized background generation.
 *
 * Two jobs it does:
 *
 *   1. Lets the reader watch a chapter being written instead of staring at a
 *      spinner for ninety seconds.
 *   2. Writes the *next* chapter while they read the current one, so moving
 *      forward feels instant.
 *
 * Concurrency is one, deliberately. Each generation costs real money and takes a
 * minute or more; running several at once would multiply spend without making
 * any single chapter arrive sooner, and a reader can only read one at a time.
 *
 * The queue is in-memory, which is the right call for a single API process and
 * the wrong one the moment there are two. When that day comes this becomes a
 * collection in Mongo with a lease column — the interface here will not change.
 */

/** Stages a reader can be shown. These map to real pipeline steps, not guesses. */
export type JobStage =
  | 'queued'
  | 'reading'
  | 'writing'
  | 'checking'
  | 'fixing'
  | 'saving'
  | 'done'
  | 'failed';

export interface Job {
  key: string;
  bookId: BookId;
  chapter: number;
  stage: JobStage;
  /** True when started by prefetch rather than by someone waiting on it. */
  background: boolean;
  queuedAt: number;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
}

/** What each stage should say to someone waiting. Written to be honest. */
export const STAGE_MESSAGE: Record<JobStage, string> = {
  queued: 'Waiting to start',
  reading: 'Reading the chapter',
  writing: 'Writing the companion',
  checking: 'Checking every verse reference',
  fixing: 'Fixing a few references',
  saving: 'Almost there',
  done: 'Ready',
  failed: 'Something went wrong',
};

function keyOf(bookId: string, chapter: number, translationId: string): string {
  return `${translationId}/${bookId}/${chapter}`;
}

export class GenerationQueue {
  readonly #service: CompanionService;
  readonly #jobs = new Map<string, Job>();
  readonly #pending: Job[] = [];
  #running = false;

  /** Guards against a runaway prefetch chain quietly draining an account. */
  readonly #maxQueued: number;

  constructor(service: CompanionService, maxQueued = 4) {
    this.#service = service;
    this.#maxQueued = maxQueued;
  }

  get(bookId: string, chapter: number, translationId = 'web'): Job | undefined {
    return this.#jobs.get(keyOf(bookId, chapter, translationId));
  }

  /**
   * Queues a chapter. Returns the existing job if one is already queued or
   * running, so a reader hammering refresh cannot start five generations.
   */
  request(
    options: GenerateOptions & { background?: boolean },
  ): Job | undefined {
    const translationId = options.translationId ?? 'web';
    const key = keyOf(options.bookId, options.chapter, translationId);

    const existing = this.#jobs.get(key);
    if (existing && existing.stage !== 'failed') return existing;

    // A background prefetch must never displace someone actually waiting.
    if (options.background === true && this.#pending.length >= this.#maxQueued) return undefined;

    const job: Job = {
      key,
      bookId: options.bookId,
      chapter: options.chapter,
      stage: 'queued',
      background: options.background === true,
      queuedAt: Date.now(),
    };

    this.#jobs.set(key, job);
    // Foreground requests jump ahead of prefetch work.
    if (job.background) this.#pending.push(job);
    else this.#pending.unshift(job);

    void this.#drain(options);
    return job;
  }

  async #drain(options: GenerateOptions): Promise<void> {
    if (this.#running) return;
    this.#running = true;

    try {
      while (this.#pending.length > 0) {
        const job = this.#pending.shift();
        if (!job) break;

        job.stage = 'reading';
        job.startedAt = Date.now();

        try {
          await this.#service.generate({
            ...options,
            bookId: job.bookId,
            chapter: job.chapter,
            onProgress: (stage) => {
              job.stage = stage;
            },
          });
          job.stage = 'done';
        } catch (error) {
          job.stage = 'failed';
          job.error = error instanceof Error ? error.message : String(error);
        } finally {
          job.finishedAt = Date.now();
        }
      }
    } finally {
      this.#running = false;
    }
  }

  /**
   * Queues the chapter after this one, so it is ready before the reader gets
   * there. Silently does nothing when it already exists — the common case, and
   * one that must not cost anything.
   */
  async prefetchNext(
    bookId: BookId,
    chapter: number,
    translationId = 'web',
  ): Promise<void> {
    const next = nextChapter(bookId, chapter);
    if (!next) return;

    const cached = await this.#service.getCached(next.bookId, next.chapter, translationId);
    if (cached) return;

    this.request({
      bookId: next.bookId,
      chapter: next.chapter,
      translationId,
      background: true,
    });
  }

  /** Snapshot for an admin or debug view. */
  list(): Job[] {
    return [...this.#jobs.values()].sort((a, b) => b.queuedAt - a.queuedAt);
  }
}

/**
 * The chapter after this one in canonical order, rolling over into the next
 * book. The symmetry partner of previousChapter in buildRequest.
 */
export function nextChapter(
  bookId: BookId,
  chapter: number,
): { bookId: BookId; chapter: number } | undefined {
  const book = getBook(bookId);
  if (!book) return undefined;

  if (chapter < book.chapterCount) return { bookId, chapter: chapter + 1 };

  const following = BOOKS.find((candidate) => candidate.number === book.number + 1);
  return following ? { bookId: following.id, chapter: 1 } : undefined;
}
