import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { api } from '../api/client';
import { CompanionPane } from '../components/reader/CompanionPane';
import { ScripturePane } from '../components/reader/ScripturePane';
import { Writing } from '../components/reader/Writing';
import type { VerseRange } from '../components/reader/types';
import { ErrorState } from '../components/ui/ErrorState';
import { Loading } from '../components/ui/Loading';
import { useAsync } from '../hooks/useAsync';
import { useCompanion } from '../hooks/useCompanion';

type Pane = 'companion' | 'scripture';

export function ReaderPage() {
  const { bookId = '', chapter: chapterParam = '1' } = useParams();
  const chapter = Number(chapterParam);

  const [activeRange, setActiveRange] = useState<VerseRange | null>(null);
  const [pane, setPane] = useState<Pane>('companion');

  // A new chapter should never inherit the previous one's highlight.
  useEffect(() => {
    setActiveRange(null);
    setPane('companion');
    window.scrollTo({ top: 0 });
  }, [bookId, chapter]);

  const books = useAsync((signal) => api.books(signal), []);
  const text = useAsync(
    (signal) => api.chapter(bookId, chapter, 'web', signal),
    [bookId, chapter],
  );

  // A missing companion is not an error to report — it is work to start. The
  // hook begins generation and reports real progress; Scripture stays readable
  // throughout, because that is the part that must never depend on the model.
  const { state: companion, retry } = useCompanion(bookId, chapter);

  const selectRange = useCallback((start: number, end: number) => {
    setActiveRange({ start, end });
    // On narrow screens the panes are stacked, so jumping to a verse has to
    // bring the Scripture pane forward or the tap appears to do nothing.
    setPane('scripture');
  }, []);

  const selectVerse = useCallback((verse: number) => {
    setActiveRange({ start: verse, end: verse });
  }, []);

  if (text.status === 'loading') return <Loading label="Opening the chapter" />;
  if (text.status === 'error') return <ErrorState error={text.error} />;

  const book = books.status === 'success' ? books.data.find((b) => b.id === bookId) : undefined;
  const chapterCount = book?.chapterCount ?? chapter;

  return (
    <div className="reader">
      <nav className="reader__bar" aria-label="Chapter navigation">
        <Link to={`/read/${bookId}`} className="reader__book">
          {text.data.bookName}
        </Link>

        <div className="reader__steps">
          {chapter > 1 ? (
            <Link to={`/read/${bookId}/${chapter - 1}`} className="step" rel="prev">
              ← {chapter - 1}
            </Link>
          ) : (
            <span className="step step--disabled">←</span>
          )}
          <span className="reader__current">
            Chapter {chapter} <span className="reader__of">of {chapterCount}</span>
          </span>
          {chapter < chapterCount ? (
            <Link to={`/read/${bookId}/${chapter + 1}`} className="step" rel="next">
              {chapter + 1} →
            </Link>
          ) : (
            <span className="step step--disabled">→</span>
          )}
        </div>

        {/* Only meaningful on narrow screens; hidden by CSS on wide ones. */}
        <div className="switch" role="tablist" aria-label="Choose a pane">
          <button
            type="button"
            role="tab"
            aria-selected={pane === 'companion'}
            className={`switch__option${pane === 'companion' ? ' switch__option--on' : ''}`}
            onClick={() => setPane('companion')}
          >
            Companion
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={pane === 'scripture'}
            className={`switch__option${pane === 'scripture' ? ' switch__option--on' : ''}`}
            onClick={() => setPane('scripture')}
          >
            Scripture
          </button>
        </div>
      </nav>

      <div className={`reader__panes reader__panes--${pane}`}>
        <div className="reader__pane reader__pane--companion">
          {companion.status === 'loading' && <Loading label="Loading the companion" />}
          {companion.status === 'error' && <ErrorState error={companion.error} />}
          {companion.status === 'writing' && (
            <div className="pane">
              <Writing job={companion.job} onRetry={retry} />
            </div>
          )}
          {companion.status === 'ready' && (
            <CompanionPane
              companion={companion.data.companion}
              activeRange={activeRange}
              onSelectRange={selectRange}
            />
          )}
        </div>

        <div className="reader__pane reader__pane--scripture">
          <ScripturePane
            chapter={text.data}
            activeRange={activeRange}
            onSelectVerse={selectVerse}
          />
        </div>
      </div>
    </div>
  );
}

// The old "not generated yet" empty state is gone: a missing companion now
// starts writing itself, so a reader never sees a dead end telling them to go
// run a command.
