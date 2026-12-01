import type { SavedVerse } from '@bible/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';

/**
 * The reader's saved passages, loaded once and kept in memory.
 *
 * Held at the app level rather than per page so the reader can tell at a glance
 * which verses they have already saved without a request every time they open a
 * chapter. Writes update local state immediately and reconcile with whatever
 * the server returns, so saving feels instant on a slow connection.
 */

interface SavedValue {
  saved: SavedVerse[];
  loading: boolean;
  /** The saved record for an exact passage, if there is one. */
  find: (bookId: string, chapter: number, start: number, end: number) => SavedVerse | undefined;
  save: (input: {
    bookId: string;
    chapter: number;
    startVerse: number;
    endVerse: number;
    note?: string;
  }) => Promise<void>;
  updateNote: (id: string, note: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

const SavedContext = createContext<SavedValue | undefined>(undefined);

export function SavedProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [saved, setSaved] = useState<SavedVerse[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Signing out must drop the list from memory, not just stop refreshing it.
    if (!user) {
      setSaved([]);
      return;
    }

    const controller = new AbortController();
    setLoading(true);

    void api
      .listSaved(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSaved(result.saved);
      })
      .catch(() => {
        /* An unreachable list must not break reading. */
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [user]);

  const find = useCallback(
    (bookId: string, chapter: number, start: number, end: number) =>
      saved.find(
        (item) =>
          item.bookId === bookId &&
          item.chapter === chapter &&
          item.startVerse === start &&
          item.endVerse === end,
      ),
    [saved],
  );

  const save = useCallback<SavedValue['save']>(async (input) => {
    const { saved: record } = await api.saveVerse({
      bookId: input.bookId as SavedVerse['bookId'],
      chapter: input.chapter,
      startVerse: input.startVerse,
      endVerse: input.endVerse,
      ...(input.note === undefined ? {} : { note: input.note }),
    });

    setSaved((current) => [record, ...current.filter((item) => item.id !== record.id)]);
  }, []);

  const updateNote = useCallback<SavedValue['updateNote']>(async (id, note) => {
    // Show the edit immediately; the server confirms a moment later.
    setSaved((current) => current.map((item) => (item.id === id ? { ...item, note } : item)));
    const { saved: record } = await api.updateNote(id, note);
    setSaved((current) => current.map((item) => (item.id === id ? record : item)));
  }, []);

  const remove = useCallback<SavedValue['remove']>(async (id) => {
    setSaved((current) => current.filter((item) => item.id !== id));
    await api.removeSaved(id);
  }, []);

  const value = useMemo(
    () => ({ saved, loading, find, save, updateNote, remove }),
    [saved, loading, find, save, updateNote, remove],
  );

  return <SavedContext.Provider value={value}>{children}</SavedContext.Provider>;
}

export function useSaved(): SavedValue {
  const value = useContext(SavedContext);
  if (!value) throw new Error('useSaved must be used inside SavedProvider');
  return value;
}
