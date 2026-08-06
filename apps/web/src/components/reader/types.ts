export interface VerseRange {
  start: number;
  end: number;
}

/** Label for a verse range, collapsing single verses. Matches the API's style. */
export function formatRange(start: number, end: number): string {
  return start === end ? `${start}` : `${start}–${end}`;
}
