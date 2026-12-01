import type { Chapter } from '@bible/shared';
import { useEffect, useRef } from 'react';

import { SaveBar } from './SaveBar';
import type { VerseRange } from './types';

/**
 * The Scripture column.
 *
 * Always present, never summarized. When a companion section is selected the
 * matching verses are highlighted and scrolled into view — that link is the
 * whole point of the product, because it is what turns an explanation into a
 * reason to go read the text.
 */
export function ScripturePane({
  chapter,
  activeRange,
  onSelectVerse,
}: {
  chapter: Chapter;
  activeRange: VerseRange | null;
  onSelectVerse: (verse: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeRange) return;

    const target = containerRef.current?.querySelector(`[data-verse="${activeRange.start}"]`);
    if (!(target instanceof HTMLElement)) return;

    // 'center' rather than 'start' so the highlighted passage sits where the eye
    // already is, instead of jumping to the very top of the column.
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeRange]);

  return (
    <div className="pane" ref={containerRef}>
      <div className="pane__header">
        <h2 className="pane__title">
          {chapter.bookName} {chapter.chapter}
        </h2>
        <span className="pane__badge">{chapter.translationId.toUpperCase()}</span>
      </div>

      {/* Only while a passage is selected, so it never sits in the way of reading. */}
      {activeRange && (
        <SaveBar
          bookId={chapter.bookId}
          bookName={chapter.bookName}
          chapter={chapter.chapter}
          range={activeRange}
        />
      )}

      <div className="scripture">
        {chapter.verses.map((verse) => {
          const active =
            activeRange !== null &&
            verse.number >= activeRange.start &&
            verse.number <= activeRange.end;

          return (
            <p
              key={verse.number}
              data-verse={verse.number}
              className={`verse${active ? ' verse--active' : ''}`}
              onClick={() => onSelectVerse(verse.number)}
            >
              <sup className="verse__number">{verse.number}</sup>
              {verse.text}
            </p>
          );
        })}
      </div>
    </div>
  );
}
