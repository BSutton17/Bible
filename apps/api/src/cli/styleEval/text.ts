/**
 * Text handling for the style harness: cleaning transcripts, cutting them into
 * segments, and measuring style with plain arithmetic.
 *
 * The metrics are deliberately crude and deliberately free. They cannot tell
 * a good joke from a bad one — that is the judge's job — but they catch the
 * failures an LLM judge is worst at noticing: sentences that have drifted long,
 * a narrator who never asks a question, prose that has quietly stopped
 * addressing the reader. And they cost nothing to run on every candidate.
 */

import { AD_TELLTALES, type VideoSpec } from './videos.js';

// ---------------------------------------------------------------------------
// Cleaning
// ---------------------------------------------------------------------------

/** Removes sponsor segments using the exact markers in the video spec. */
export function stripAds(raw: string, video: VideoSpec): string {
  let text = raw;

  const find = (needle: string, from = 0): number => {
    const at = text.indexOf(needle, from);
    if (at < 0) {
      throw new Error(`[${video.id}] ad marker not found: "${needle}". Has Oversimplified.txt changed?`);
    }
    return at;
  };

  if (video.closingAdStartsAt) {
    text = text.slice(0, find(video.closingAdStartsAt));
  }
  for (const ad of video.midrollAds ?? []) {
    const start = find(ad.start);
    const end = find(ad.end, start) + ad.end.length;
    text = `${text.slice(0, start)} ${text.slice(end)}`;
  }
  if (video.openingAdEndsWith) {
    text = text.slice(find(video.openingAdEndsWith) + video.openingAdEndsWith.length);
  }

  for (const pattern of AD_TELLTALES) {
    const hit = pattern.exec(text);
    if (hit) {
      throw new Error(`[${video.id}] sponsor text survived ad removal near: "${hit[0]}"`);
    }
  }
  return text;
}

/**
 * Turns a transcript into readable prose: sound cues and speaker tags out,
 * one dialogue turn per line where the transcript marks turns.
 */
export function cleanTranscript(text: string): string {
  return text
    .replace(/\([^)]{0,80}\)/g, ' ') // (dramatic music), (crowd cheers)
    .replace(/\*[^*]{0,80}\*/g, ' ') // *Fancy music*
    .replace(/\s*-\s*\[[^\]]{1,40}\]\s*/g, '\n') // - [Narrator]
    .replace(/\s+-\s+(?=[A-Z"])/g, '\n') // untagged "- " turn markers
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();
}

// ---------------------------------------------------------------------------
// Sentences and segments
// ---------------------------------------------------------------------------

export function splitSentences(text: string): string[] {
  return text
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?]["”’]?)\s+(?=["“‘(]?[A-Z0-9])/)
    .map((s) => s.trim())
    .filter((s) => /[A-Za-z]/.test(s));
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
}

/**
 * Cuts text into roughly `targetWords`-sized pieces on sentence boundaries,
 * folding a short remainder into the last piece rather than leaving a stub
 * too small to judge.
 */
export function segmentText(text: string, targetWords: number): string[] {
  const sentences = splitSentences(text);
  const segments: string[][] = [];
  let current: string[] = [];
  let words = 0;

  for (const sentence of sentences) {
    current.push(sentence);
    words += countWords(sentence);
    if (words >= targetWords) {
      segments.push(current);
      current = [];
      words = 0;
    }
  }
  if (current.length > 0) {
    const last = segments.at(-1);
    if (last && words < targetWords / 2) last.push(...current);
    else segments.push(current);
  }
  return segments.map((s) => s.join(' '));
}

/** Evenly spaced, deterministic pick of `count` indexes out of `total`. */
export function spreadPick(total: number, count: number): number[] {
  if (count >= total) return Array.from({ length: total }, (_, i) => i);
  return Array.from({ length: count }, (_, i) => Math.floor(((i + 0.5) * total) / count));
}

/**
 * Strips the scaffolding out of an exemplar or a model answer so only the
 * prose is measured: banner lines, verse-range lines, labels.
 */
export function proseOnly(text: string): string {
  return text
    .split('\n')
    .filter((line) => {
      const t = line.trim();
      if (t === '') return true;
      if (/^[=-]{5,}$/.test(t)) return false;
      if (/^\d+(-\d+)?$/.test(t)) return false;
      if (/^(EXAMPLE|Demonstrates|RECAP:|WORKED EXAMPLES|END OF EXAMPLES)/.test(t)) return false;
      return true;
    })
    .join('\n');
}

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

export const METRIC_NAMES = [
  'avgSentenceWords',
  'shortSentencePct',
  'longSentencePct',
  'questionPct',
  'exclamationPct',
  'youPer1k',
  'contractionsPer1k',
  'spokenStartPct',
  'numbersPer1k',
] as const;

export type MetricName = (typeof METRIC_NAMES)[number];
export type Metrics = Record<MetricName, number>;

export const METRIC_LABELS: Record<MetricName, string> = {
  avgSentenceWords: 'Average sentence length (words)',
  shortSentencePct: 'Punch sentences, 5 words or fewer (%)',
  longSentencePct: 'Long sentences, 25+ words (%)',
  questionPct: 'Questions (%)',
  exclamationPct: 'Exclamations (%)',
  youPer1k: '"you/your" per 1,000 words',
  contractionsPer1k: 'Contractions per 1,000 words',
  spokenStartPct: 'Sentences opening with So/And/But/Now/Well/Then (%)',
  numbersPer1k: 'Numbers per 1,000 words (fact density)',
};

const NUMBER_WORDS =
  /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|hundreds|thousand|thousands|million|millions|first|second|third)\b/gi;

export function measure(text: string): Metrics {
  const sentences = splitSentences(text);
  const words = Math.max(1, countWords(text));
  const n = Math.max(1, sentences.length);
  const lengths = sentences.map(countWords);
  const pct = (count: number): number => (100 * count) / n;
  const per1k = (count: number): number => (1000 * count) / words;

  return {
    avgSentenceWords: lengths.reduce((a, b) => a + b, 0) / n,
    shortSentencePct: pct(lengths.filter((l) => l <= 5).length),
    longSentencePct: pct(lengths.filter((l) => l >= 25).length),
    questionPct: pct(sentences.filter((s) => /\?["”’]?$/.test(s)).length),
    exclamationPct: pct(sentences.filter((s) => /!["”’]?$/.test(s)).length),
    youPer1k: per1k((text.match(/\b(you|your|you're|yourself)\b/gi) ?? []).length),
    contractionsPer1k: per1k((text.match(/\b\w+['’](s|t|re|ve|ll|d|m)\b/gi) ?? []).length),
    spokenStartPct: pct(sentences.filter((s) => /^["“]?(So|And|But|Now|Well|Then)\b/.test(s)).length),
    numbersPer1k: per1k((text.match(/\b\d[\d,.]*\b/g) ?? []).length + (text.match(NUMBER_WORDS) ?? []).length),
  };
}

export interface Profile {
  mean: Metrics;
  sd: Metrics;
  samples: number;
}

export function buildProfile(samples: readonly Metrics[]): Profile {
  const mean = {} as Metrics;
  const sd = {} as Metrics;
  for (const name of METRIC_NAMES) {
    const values = samples.map((m) => m[name]);
    const mu = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
    const variance = values.reduce((a, v) => a + (v - mu) ** 2, 0) / Math.max(1, values.length - 1);
    mean[name] = mu;
    // Floor the spread so a metric that happens to be uniform in the reference
    // cannot turn a tiny difference into an enormous z-score.
    sd[name] = Math.max(Math.sqrt(variance), Math.abs(mu) * 0.1, 0.5);
  }
  return { mean, sd, samples: samples.length };
}

/** How many standard deviations each metric sits from the reference. */
export function zScores(metrics: Metrics, profile: Profile): Metrics {
  const z = {} as Metrics;
  for (const name of METRIC_NAMES) z[name] = (metrics[name] - profile.mean[name]) / profile.sd[name];
  return z;
}

/** Mean absolute z-score across all metrics. Lower is closer to the reference. */
export function styleDistance(metrics: Metrics, profile: Profile): number {
  const z = zScores(metrics, profile);
  return METRIC_NAMES.reduce((sum, name) => sum + Math.abs(z[name]), 0) / METRIC_NAMES.length;
}

// ---------------------------------------------------------------------------
// Copy detection
// ---------------------------------------------------------------------------

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function ngramSet(text: string, n: number): Set<string> {
  const w = words(text);
  const set = new Set<string>();
  for (let i = 0; i + n <= w.length; i += 1) set.add(w.slice(i, i + n).join(' '));
  return set;
}

/** Word runs of length `n` that appear in both texts. */
export function sharedNgrams(text: string, reference: Set<string>, n: number): string[] {
  const w = words(text);
  const hits = new Set<string>();
  for (let i = 0; i + n <= w.length; i += 1) {
    const gram = w.slice(i, i + n).join(' ');
    if (reference.has(gram)) hits.add(gram);
  }
  return [...hits];
}
