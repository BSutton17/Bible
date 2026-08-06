/**
 * Text cleanup applied to every verse on the way in.
 *
 * The upstream feed carries inconsistent padding (some verses begin with two
 * spaces, others end with them) which would show up as ragged indentation in a
 * justified reading column. We normalize once at ingestion rather than in the
 * renderer, so every consumer — reader, AI prompt, search index — sees the same
 * canonical string and identical text always hashes identically.
 *
 * We deliberately preserve typographic quotes and em dashes: they are part of
 * what makes the text pleasant to read, and flattening them to ASCII would make
 * the reading experience feel cheaper for no benefit.
 */

/** Characters that carry no meaning but break layout and hashing. */
const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

export function normalizeVerseText(raw: string): string {
  return raw
    .replace(ZERO_WIDTH, '')
    .replace(CONTROL, '')
    .replace(/\u00A0/g, ' ') // non-breaking space -> normal space
    .replace(/\s+/g, ' ') // collapse runs, including newlines mid-verse
    .trim();
}

/**
 * Upstream verse arrays are usually in order, but we never assume it. Sorting
 * and de-duplicating here means the derived verse counts — which the AI output
 * validator trusts absolutely — cannot be thrown off by a malformed feed.
 */
export function normalizeVerses(
  verses: readonly { verse: number; text: string }[],
): { number: number; text: string }[] {
  const byNumber = new Map<number, string>();

  for (const verse of verses) {
    const text = normalizeVerseText(verse.text);
    if (text.length === 0) continue;

    // Some translations split a verse across multiple entries; join rather than
    // overwrite so no words are silently dropped.
    const existing = byNumber.get(verse.verse);
    byNumber.set(verse.verse, existing ? `${existing} ${text}` : text);
  }

  return [...byNumber.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([number, text]) => ({ number, text }));
}
