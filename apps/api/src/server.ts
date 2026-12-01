import { BOOKS, DEFAULT_TRANSLATION_ID, getVerseCount, isBookId } from '@bible/shared';
import cors from '@fastify/cors';
import Fastify from 'fastify';

import cookie from '@fastify/cookie';

import { CompanionService } from './ai/generateCompanion.js';
import { registerAuthRoutes } from './auth/routes.js';
import { registerSavedRoutes } from './saved/routes.js';
import { ensureSavedVerseIndexes } from './saved/store.js';
import { GenerationQueue, STAGE_MESSAGE, type Job } from './ai/generationQueue.js';
import { getConfig } from './config.js';
import { closeMongo, ensureIndexes, isMongoConfigured } from './db/mongo.js';
import { ChapterNotFoundError } from './scripture/chapterRepository.js';
import { createChapterRepository, describeStorage } from './storage.js';

/**
 * The API.
 *
 * Reading is separated from generating on purpose. `GET /companions` is a
 * cache-only read that can never spend tokens or block on a model — it is the
 * reader's hot path and must stay fast and cheap. Generation is its own
 * endpoint, so an accidental cache miss during a traffic spike cannot turn into
 * an unbounded API bill.
 */

const config = getConfig();
const chapters = createChapterRepository();
const companions = new CompanionService({ chapters });
const queue = new GenerationQueue(companions);

function describeJob(job: Job | undefined) {
  if (!job) return null;
  return {
    stage: job.stage,
    message: STAGE_MESSAGE[job.stage],
    background: job.background,
    elapsedMs: (job.finishedAt ?? Date.now()) - (job.startedAt ?? job.queuedAt),
    error: job.error ?? null,
  };
}

const app = Fastify({
  logger: { level: config.NODE_ENV === 'production' ? 'info' : 'debug' },
});

/** Explicit opt-in outside development — see config.ts. */
const generationAllowed = config.ALLOW_GENERATION || config.NODE_ENV === 'development';

// In production only the configured front-end origins may call the API. In
// development anything goes, because the Vite proxy already makes it one origin.
//
// credentials:true is required for the session cookie to survive a cross-origin
// call, and it is precisely why the allowed origins must be an explicit list
// rather than a wildcard — a permissive origin plus credentials would let any
// site on the internet act as a signed-in reader.
await app.register(cors, {
  origin:
    config.NODE_ENV === 'production'
      ? (config.CORS_ORIGINS?.split(',').map((origin) => origin.trim()) ?? false)
      : true,
  credentials: true,
});

await app.register(cookie);

app.get('/health', () => ({ status: 'ok' }));

/**
 * A directory at the root.
 *
 * Anyone who opens the API host directly — and someone always does — should
 * find out what this is rather than a bare 404 that reads like an outage.
 */
app.get('/', () => ({
  service: 'Bible Companion API',
  status: 'ok',
  endpoints: {
    books: '/api/books',
    chapter: '/api/chapters/:bookId/:chapter',
    companion: '/api/companions/:bookId/:chapter',
    companionStatus: '/api/companions/:bookId/:chapter/status',
    health: '/health',
  },
  example: '/api/chapters/genesis/1',
}));

app.get('/api/books', () =>
  BOOKS.map((book) => ({
    id: book.id,
    name: book.name,
    testament: book.testament,
    genre: book.genre,
    chapterCount: book.chapterCount,
  })),
);

interface ChapterParams {
  bookId: string;
  chapter: string;
}
interface TranslationQuery {
  translation?: string;
}

app.get<{ Params: ChapterParams; Querystring: TranslationQuery }>(
  '/api/chapters/:bookId/:chapter',
  async (request, reply) => {
    const { bookId, chapter } = request.params;
    const translationId = request.query.translation ?? DEFAULT_TRANSLATION_ID;

    if (!isBookId(bookId)) return reply.status(404).send({ error: `Unknown book "${bookId}"` });

    const chapterNumber = Number(chapter);
    if (!Number.isInteger(chapterNumber)) {
      return reply.status(400).send({ error: 'Chapter must be a whole number' });
    }

    try {
      return await chapters.getChapter(bookId, chapterNumber, translationId);
    } catch (error) {
      if (error instanceof ChapterNotFoundError) {
        return reply.status(404).send({ error: error.message });
      }
      throw error;
    }
  },
);

app.get<{ Params: ChapterParams; Querystring: TranslationQuery }>(
  '/api/companions/:bookId/:chapter',
  async (request, reply) => {
    const { bookId, chapter } = request.params;
    const translationId = request.query.translation ?? DEFAULT_TRANSLATION_ID;

    if (!isBookId(bookId)) return reply.status(404).send({ error: `Unknown book "${bookId}"` });

    const chapterNumber = Number(chapter);
    if (getVerseCount(bookId, chapterNumber, translationId) === undefined) {
      return reply.status(404).send({ error: `${bookId} ${chapter} is not in the canon` });
    }

    const record = await companions.getCached(bookId, chapterNumber, translationId);
    if (!record) {
      return reply.status(404).send({
        error: 'No companion has been generated for this chapter yet.',
        job: describeJob(queue.get(bookId, chapterNumber, translationId)),
      });
    }

    // The reader has what they came for. Start the next chapter now, so moving
    // forward is instant rather than another minute of waiting. Fire and
    // forget — nothing about this response depends on it, and a prefetch
    // failure must never surface as a failed read.
    if (config.PREFETCH_NEXT_CHAPTER) {
      void queue.prefetchNext(bookId, chapterNumber, translationId).catch(() => {});
    }

    return record;
  },
);

/** Progress for a chapter being written. Polled by the reader while it waits. */
app.get<{ Params: ChapterParams; Querystring: TranslationQuery }>(
  '/api/companions/:bookId/:chapter/status',
  async (request, reply) => {
    const { bookId, chapter } = request.params;
    if (!isBookId(bookId)) return reply.status(404).send({ error: `Unknown book "${bookId}"` });

    const translationId = request.query.translation ?? DEFAULT_TRANSLATION_ID;
    const chapterNumber = Number(chapter);
    const record = await companions.getCached(bookId, chapterNumber, translationId);

    return {
      ready: record !== undefined,
      job: describeJob(queue.get(bookId, chapterNumber, translationId)),
    };
  },
);

/**
 * Starts a chapter and returns immediately.
 *
 * Non-blocking on purpose. Generation takes upward of a minute, which is far
 * longer than any sensible HTTP timeout and long enough that holding the
 * connection open would strand the reader with no idea whether anything is
 * happening. The client polls /status instead and watches real progress.
 */
app.post<{ Params: ChapterParams; Querystring: TranslationQuery }>(
  '/api/companions/:bookId/:chapter/generate',
  async (request, reply) => {
    if (!generationAllowed) {
      return reply.status(403).send({
        error:
          'Generation is disabled on this server. Set ALLOW_GENERATION=true to enable it — ' +
          'note that it spends from the configured OpenAI account on every call.',
      });
    }

    const { bookId, chapter } = request.params;
    if (!isBookId(bookId)) return reply.status(404).send({ error: `Unknown book "${bookId}"` });

    const chapterNumber = Number(chapter);
    const translationId = request.query.translation ?? DEFAULT_TRANSLATION_ID;

    if (getVerseCount(bookId, chapterNumber, translationId) === undefined) {
      return reply.status(404).send({ error: `${bookId} ${chapter} is not in the canon` });
    }

    const existing = await companions.getCached(bookId, chapterNumber, translationId);
    if (existing) return reply.status(200).send({ ready: true, job: null });

    const job = queue.request({ bookId, chapter: chapterNumber, translationId });
    return reply.status(202).send({ ready: false, job: describeJob(job) });
  },
);

// Indexes are created at boot rather than by a migration step: they are
// idempotent, and a deploy that forgets to run migrations should not quietly
// degrade every query to a collection scan.
registerAuthRoutes(app);
registerSavedRoutes(app, chapters);

if (isMongoConfigured()) {
  await ensureIndexes();
  await ensureSavedVerseIndexes();
}

// Close the pool on shutdown so Atlas reclaims connections immediately instead
// of holding them until they time out — the connection limit is finite.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void (async () => {
      await app.close();
      await closeMongo();
      process.exit(0);
    })();
  });
}

app.log.info(`Storage: ${describeStorage()}`);
await app.listen({ port: config.PORT, host: '0.0.0.0' });
