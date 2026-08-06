import type { InlineQuote } from '@bible/shared';
import { Fragment } from 'react';

/**
 * Renders a section's prose, marking quoted Scripture.
 *
 * The model returns plain text plus a list of quotations and the verses they
 * came from. Finding each quotation's substring here — rather than accepting
 * markup from the model — is what lets the app own every link and guarantees
 * nothing arbitrary is ever injected into the page.
 *
 * A quotation that cannot be found is skipped silently rather than breaking the
 * paragraph. The validator already rejects that case at generation time, so
 * reaching it means something upstream changed, and a reader should still get
 * readable prose while we notice.
 */

interface Segment {
  text: string;
  quote?: InlineQuote;
}

/** Splits one paragraph into plain and quoted runs, left to right. */
function segment(paragraph: string, quotes: readonly InlineQuote[]): Segment[] {
  const hits = quotes
    .map((quote) => ({ quote, index: paragraph.indexOf(quote.text) }))
    .filter((hit) => hit.index !== -1)
    .sort((a, b) => a.index - b.index);

  const segments: Segment[] = [];
  let cursor = 0;

  for (const hit of hits) {
    // Skip a quotation that overlaps one already placed.
    if (hit.index < cursor) continue;
    if (hit.index > cursor) segments.push({ text: paragraph.slice(cursor, hit.index) });
    segments.push({ text: hit.quote.text, quote: hit.quote });
    cursor = hit.index + hit.quote.text.length;
  }

  if (cursor < paragraph.length) segments.push({ text: paragraph.slice(cursor) });
  return segments;
}

export function SectionBody({
  body,
  quotes,
  onSelectRange,
}: {
  body: string;
  quotes: readonly InlineQuote[];
  onSelectRange: (start: number, end: number) => void;
}) {
  const paragraphs = body.split(/\n{2,}/).filter((paragraph) => paragraph.trim() !== '');

  return (
    <>
      {paragraphs.map((paragraph, paragraphIndex) => (
        <p key={paragraphIndex} className="prose">
          {segment(paragraph, quotes).map((piece, pieceIndex) =>
            piece.quote ? (
              <button
                key={pieceIndex}
                type="button"
                className="scripture-quote"
                onClick={() => onSelectRange(piece.quote!.startVerse, piece.quote!.endVerse)}
                title={`Show verse${piece.quote.startVerse === piece.quote.endVerse ? '' : 's'} ${
                  piece.quote.startVerse
                }${
                  piece.quote.startVerse === piece.quote.endVerse
                    ? ''
                    : `–${piece.quote.endVerse}`
                }`}
              >
                {piece.text}
              </button>
            ) : (
              // Preserve single newlines so dialogue keeps one speaker per line.
              <Fragment key={pieceIndex}>
                {piece.text.split('\n').map((line, lineIndex, lines) => (
                  <Fragment key={lineIndex}>
                    {line}
                    {lineIndex < lines.length - 1 && <br />}
                  </Fragment>
                ))}
              </Fragment>
            ),
          )}
        </p>
      ))}
    </>
  );
}
