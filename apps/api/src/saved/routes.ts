import { getVerseCount, isBookId, type BookId } from '@bible/shared';
import type { FastifyInstance } from 'fastify';

import { requireUserId } from '../auth/routes.js';
import type { ChapterRepository } from '../scripture/chapterRepository.js';
import { listSaved, removeSaved, saveVerse, updateNote } from './store.js';

/**
 * Saved verses and notes.
 *
 * Verse ranges are validated against the canon before anything is written. The
 * favourites list is rendered from what we store, so accepting "Genesis 1:99"
 * would put a permanently broken row in front of the reader with no way to
 * reach the passage it claims to point at.
 */

/** Notes are for the reader's own thoughts, not for pasting a book into. */
const MAX_NOTE_LENGTH = 4_000;
/** Enough for a long passage; short enough that the list stays readable. */
const MAX_EXCERPT_LENGTH = 1_200;

interface SaveBody {
  bookId?: string;
  chapter?: number;
  startVerse?: number;
  endVerse?: number;
  translationId?: string;
  note?: string;
}

export function registerSavedRoutes(app: FastifyInstance, chapters: ChapterRepository): void {
  app.get('/api/saved', async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    return { saved: await listSaved(userId) };
  });

  app.post<{ Body: SaveBody }>('/api/saved', async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;

    const body = request.body ?? {};
    const { bookId, chapter, startVerse } = body;
    const endVerse = body.endVerse ?? startVerse;
    const translationId = body.translationId ?? 'web';

    if (typeof bookId !== 'string' || !isBookId(bookId)) {
      return reply.status(400).send({ error: 'Unknown book.' });
    }
    if (
      !Number.isInteger(chapter) ||
      !Number.isInteger(startVerse) ||
      !Number.isInteger(endVerse)
    ) {
      return reply.status(400).send({ error: 'Chapter and verses must be whole numbers.' });
    }

    const verseCount = getVerseCount(bookId as BookId, chapter as number, translationId);
    if (verseCount === undefined) {
      return reply.status(400).send({ error: 'That chapter is not in the canon.' });
    }
    if (
      (startVerse as number) < 1 ||
      (endVerse as number) > verseCount ||
      (startVerse as number) > (endVerse as number)
    ) {
      return reply
        .status(400)
        .send({ error: `That chapter has ${verseCount} verses.` });
    }

    const note = typeof body.note === 'string' ? body.note.slice(0, MAX_NOTE_LENGTH) : '';

    // Capture the text now so the favourites list renders in one query rather
    // than fanning out to fetch every saved chapter.
    const text = await chapters.getChapter(bookId as BookId, chapter as number, translationId);
    const excerpt = text.verses
      .filter(
        (verse) => verse.number >= (startVerse as number) && verse.number <= (endVerse as number),
      )
      .map((verse) => verse.text)
      .join(' ')
      .slice(0, MAX_EXCERPT_LENGTH);

    const saved = await saveVerse(userId, {
      bookId: bookId as BookId,
      chapter: chapter as number,
      startVerse: startVerse as number,
      endVerse: endVerse as number,
      translationId,
      note,
      excerpt,
    });

    return reply.status(201).send({ saved });
  });

  app.patch<{ Params: { id: string }; Body: { note?: string } }>(
    '/api/saved/:id',
    async (request, reply) => {
      const userId = requireUserId(request, reply);
      if (!userId) return;

      const note = request.body?.note;
      if (typeof note !== 'string') {
        return reply.status(400).send({ error: 'A note is required.' });
      }

      const saved = await updateNote(userId, request.params.id, note.slice(0, MAX_NOTE_LENGTH));
      if (!saved) return reply.status(404).send({ error: 'Not found.' });
      return { saved };
    },
  );

  app.delete<{ Params: { id: string } }>('/api/saved/:id', async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;

    const removed = await removeSaved(userId, request.params.id);
    if (!removed) return reply.status(404).send({ error: 'Not found.' });
    return reply.status(204).send();
  });
}
