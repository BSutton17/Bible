import { useEffect, useState } from 'react';

import { useAuth } from '../../auth/AuthProvider';
import { SignInButton } from '../../auth/SignIn';
import { useSaved } from '../../saved/SavedProvider';
import { formatRange, type VerseRange } from './types';

/**
 * Save the selected passage, with a note.
 *
 * Appears only when a range is selected, so it never sits in the way of
 * reading. A signed-out reader still sees what the control does and is offered
 * sign-in at the moment they want it — which is a far better ask than a wall in
 * front of the whole app.
 */
export function SaveBar({
  bookId,
  bookName,
  chapter,
  range,
}: {
  bookId: string;
  bookName: string;
  chapter: number;
  range: VerseRange;
}) {
  const { user } = useAuth();
  const { find, save, updateNote, remove } = useSaved();

  const existing = find(bookId, chapter, range.start, range.end);
  const [note, setNote] = useState(existing?.note ?? '');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Moving to a different passage must not carry the previous note along.
  useEffect(() => {
    setNote(existing?.note ?? '');
    setOpen(false);
    setError(null);
  }, [existing?.id, range.start, range.end, bookId, chapter]);

  const label = `${bookName} ${chapter}:${formatRange(range.start, range.end)}`;

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="savebar">
        <span className="savebar__label">{label}</span>
        <span className="savebar__hint">Sign in to save verses and write notes</span>
        <SignInButton />
      </div>
    );
  }

  return (
    <div className="savebar">
      <div className="savebar__row">
        <span className="savebar__label">{label}</span>

        <button
          type="button"
          className={`savebar__save${existing ? ' savebar__save--on' : ''}`}
          disabled={busy}
          onClick={() =>
            void run(async () => {
              if (existing) {
                await remove(existing.id);
              } else {
                await save({
                  bookId,
                  chapter,
                  startVerse: range.start,
                  endVerse: range.end,
                  note,
                });
                setOpen(true);
              }
            })
          }
        >
          {existing ? 'Saved' : 'Save'}
        </button>

        <button
          type="button"
          className="savebar__note-toggle"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {existing?.note ? 'Edit note' : 'Add note'}
        </button>
      </div>

      {open && (
        <div className="savebar__note">
          <label className="savebar__note-label" htmlFor="verse-note">
            Your note on {label}
          </label>
          <textarea
            id="verse-note"
            className="savebar__textarea"
            value={note}
            rows={3}
            placeholder="What stood out to you?"
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="savebar__note-actions">
            <button
              type="button"
              className="savebar__primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (existing) {
                    await updateNote(existing.id, note);
                  } else {
                    await save({
                      bookId,
                      chapter,
                      startVerse: range.start,
                      endVerse: range.end,
                      note,
                    });
                  }
                  setOpen(false);
                })
              }
            >
              {busy ? 'Saving…' : 'Save note'}
            </button>
          </div>
        </div>
      )}

      {error && <p className="savebar__error">{error}</p>}
    </div>
  );
}
