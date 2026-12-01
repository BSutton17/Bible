import type { SavedVerse } from '@bible/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useAuth } from '../auth/AuthProvider';
import { SignInButton } from '../auth/SignIn';
import { formatRange } from '../components/reader/types';
import { Loading } from '../components/ui/Loading';
import { useSaved } from '../saved/SavedProvider';

/** Turns a slug into something readable: "1-corinthians" -> "1 Corinthians". */
function bookLabel(bookId: string): string {
  return bookId
    .split('-')
    .map((part) => (/^\d+$/.test(part) ? part : part[0]?.toUpperCase() + part.slice(1)))
    .join(' ');
}

export function FavoritesPage() {
  const { user, loading: authLoading } = useAuth();
  const { saved, loading } = useSaved();

  if (authLoading) return <Loading label="Loading" />;

  if (!user) {
    return (
      <div className="page">
        <div className="intro">
          <h1 className="intro__title">Your saved verses</h1>
          <p className="intro__lede">
            Sign in to keep the passages that matter to you, with your own notes attached. They
            stay with your account, so they are there on any device.
          </p>
          <div className="favorites__signin">
            <SignInButton />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="intro">
        <h1 className="intro__title">Saved verses</h1>
        <p className="intro__lede">
          {saved.length === 0
            ? 'Nothing saved yet. While reading, select a passage and tap Save.'
            : `${saved.length} ${saved.length === 1 ? 'passage' : 'passages'}, newest first.`}
        </p>
      </div>

      {loading && saved.length === 0 && <Loading label="Loading your verses" />}

      <ul className="favorites">
        {saved.map((item) => (
          <SavedCard key={item.id} item={item} />
        ))}
      </ul>
    </div>
  );
}

function SavedCard({ item }: { item: SavedVerse }) {
  const { updateNote, remove } = useSaved();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(item.note);
  const [busy, setBusy] = useState(false);

  const reference = `${bookLabel(item.bookId)} ${item.chapter}:${formatRange(
    item.startVerse,
    item.endVerse,
  )}`;

  return (
    <li className="favorite">
      <div className="favorite__head">
        <Link className="favorite__ref" to={`/read/${item.bookId}/${item.chapter}`}>
          {reference}
        </Link>
        <span className="favorite__translation">{item.translationId.toUpperCase()}</span>
        <button
          type="button"
          className="favorite__remove"
          aria-label={`Remove ${reference}`}
          onClick={() => void remove(item.id)}
        >
          Remove
        </button>
      </div>

      <blockquote className="favorite__excerpt">{item.excerpt}</blockquote>

      {editing ? (
        <div className="favorite__editor">
          <textarea
            className="savebar__textarea"
            value={note}
            rows={3}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="savebar__note-actions">
            <button
              type="button"
              className="savebar__primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void updateNote(item.id, note)
                  .then(() => setEditing(false))
                  .finally(() => setBusy(false));
              }}
            >
              {busy ? 'Saving…' : 'Save note'}
            </button>
            <button
              type="button"
              className="savebar__note-toggle"
              onClick={() => {
                setNote(item.note);
                setEditing(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="favorite__note-row">
          {item.note ? (
            <p className="favorite__note">{item.note}</p>
          ) : (
            <p className="favorite__note favorite__note--empty">No note yet</p>
          )}
          <button
            type="button"
            className="savebar__note-toggle"
            onClick={() => setEditing(true)}
          >
            {item.note ? 'Edit' : 'Add note'}
          </button>
        </div>
      )}
    </li>
  );
}
