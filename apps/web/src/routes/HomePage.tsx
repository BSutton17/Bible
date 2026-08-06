import { Link } from 'react-router-dom';

import { api, type BookSummary } from '../api/client';
import { ErrorState } from '../components/ui/ErrorState';
import { Loading } from '../components/ui/Loading';
import { useAsync } from '../hooks/useAsync';

const TESTAMENTS = [
  { id: 'old' as const, label: 'Old Testament' },
  { id: 'new' as const, label: 'New Testament' },
];

export function HomePage() {
  const state = useAsync((signal) => api.books(signal), []);

  return (
    <div className="page">
      <div className="intro">
        <h1 className="intro__title">Read the Bible with someone who knows it well</h1>
        <p className="intro__lede">
          Every chapter comes with a companion that explains the history, the people, and the
          places — so the parts that made you stop last time finally make sense.
        </p>
      </div>

      {state.status === 'loading' && <Loading label="Loading the library" />}
      {state.status === 'error' && <ErrorState error={state.error} />}
      {state.status === 'success' &&
        TESTAMENTS.map((testament) => (
          <BookGroup
            key={testament.id}
            label={testament.label}
            books={state.data.filter((book) => book.testament === testament.id)}
          />
        ))}
    </div>
  );
}

function BookGroup({ label, books }: { label: string; books: BookSummary[] }) {
  const headingId = `group-${label.replace(/\s+/g, '-').toLowerCase()}`;

  return (
    <section className="group" aria-labelledby={headingId}>
      <h2 id={headingId} className="group__heading">
        {label}
      </h2>
      <ul className="book-grid">
        {books.map((book) => (
          <li key={book.id}>
            <Link to={`/read/${book.id}`} className="book-card">
              <span className="book-card__name">{book.name}</span>
              <span className="book-card__meta">{book.chapterCount}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
