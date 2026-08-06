import { Link, useParams } from 'react-router-dom';

import { api } from '../api/client';
import { ErrorState } from '../components/ui/ErrorState';
import { Loading } from '../components/ui/Loading';
import { useAsync } from '../hooks/useAsync';

export function BookPage() {
  const { bookId = '' } = useParams();
  const state = useAsync((signal) => api.books(signal), [bookId]);

  if (state.status === 'loading') return <Loading label="Loading" />;
  if (state.status === 'error') return <ErrorState error={state.error} />;

  const book = state.data.find((candidate) => candidate.id === bookId);
  if (!book) {
    return <ErrorState error={new Error(`There is no book called "${bookId}".`)} />;
  }

  return (
    <div className="page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link to="/">All books</Link>
      </nav>

      <h1 className="book-title">{book.name}</h1>
      <p className="book-subtitle">
        {book.chapterCount} {book.chapterCount === 1 ? 'chapter' : 'chapters'}
      </p>

      <ul className="chapter-grid">
        {Array.from({ length: book.chapterCount }, (_, index) => index + 1).map((chapter) => (
          <li key={chapter}>
            <Link
              to={`/read/${book.id}/${chapter}`}
              className="chapter-chip"
              aria-label={`${book.name} chapter ${chapter}`}
            >
              {chapter}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
