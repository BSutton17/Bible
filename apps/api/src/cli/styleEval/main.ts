/**
 * Style evaluation harness: how close does the narration voice get to the
 * OverSimplified reference transcripts, and does a prompt edit move it closer?
 *
 *   npm run style-eval -- prepare                     free: strip ads, segment, split
 *   npm run style-eval -- metrics                     free: reference profile + exemplar check
 *   npm run style-eval -- run --split train --mock    free: full pipeline, stubbed models
 *   npm run style-eval -- run --split train --label r1          paid
 *   npm run style-eval -- run --split test  --label final       paid, scores only
 *   npm run style-eval -- compare --a baseline --b final --split test
 *
 * THE LOOP. Run train, read the gaps, edit the voice (styleGuide.v2.ts /
 * exemplars.v2.ts), run train again. The test split is scored before the first
 * edit and once at the end, and its run prints scores only — no gaps, no
 * critiques — so nothing learned from the test videos can leak into the prompt.
 *
 * Everything written lives under data/style-eval/, which is gitignored: the
 * segments and outlines are derived from copyrighted transcripts.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import OpenAI from 'openai';

import { EXEMPLARS_V1 } from '../../ai/prompts/exemplars.v1.js';
import { EXEMPLARS_V2 } from '../../ai/prompts/exemplars.v2.js';
import { REPO_ROOT, getConfig } from '../../config.js';
import {
  Meter,
  MockJudgeModel,
  MockTextModel,
  OpenAIJudgeModel,
  OpenAITextModel,
  type JudgeModel,
  type TextModel,
} from './models.js';
import {
  JUDGE_INSTRUCTIONS,
  JUDGE_SCORE_NAMES,
  OUTLINE_INSTRUCTIONS,
  generatorInput,
  generatorInstructions,
  judgeInput,
  outlineInput,
  weightedOverall,
  type JudgeVerdict,
} from './prompts.js';
import {
  METRIC_LABELS,
  METRIC_NAMES,
  buildProfile,
  cleanTranscript,
  countWords,
  measure,
  ngramSet,
  proseOnly,
  segmentText,
  sharedNgrams,
  spreadPick,
  stripAds,
  styleDistance,
  type Metrics,
  type Profile,
} from './text.js';
import { VIDEOS, type Split } from './videos.js';

const TRANSCRIPTS = resolve(REPO_ROOT, 'Oversimplified.txt');
const OUT = resolve(REPO_ROOT, 'data', 'style-eval');
const CORPUS = resolve(OUT, 'corpus.json');
const SEGMENT_WORDS = 1000;
/** A run is flagged if the candidate shares this many consecutive words with any transcript. */
const COPY_NGRAM = 7;

interface Segment {
  id: string;
  index: number;
  text: string;
  words: number;
}
interface CorpusVideo {
  id: string;
  title: string;
  split: Split;
  rawWords: number;
  words: number;
  segments: Segment[];
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function writeText(path: string, value: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, value);
}

function loadCorpus(): CorpusVideo[] {
  if (!existsSync(CORPUS)) throw new Error('No corpus yet. Run: npm run style-eval -- prepare');
  return JSON.parse(readFileSync(CORPUS, 'utf8')) as CorpusVideo[];
}

function trainProfile(corpus: CorpusVideo[]): Profile {
  const samples = corpus
    .filter((v) => v.split === 'train')
    .flatMap((v) => v.segments.map((s) => measure(s.text)));
  return buildProfile(samples);
}

const mean = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
const fmt = (n: number, digits = 1): string => n.toFixed(digits);

function parseArgs(argv: string[]): { command: string; flags: Map<string, string | true> } {
  const [command = 'help', ...rest] = argv;
  const flags = new Map<string, string | true>();
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i] as string;
    if (!arg.startsWith('--')) continue;
    const [key, inline] = arg.slice(2).split('=', 2) as [string, string | undefined];
    const next = rest[i + 1];
    if (inline !== undefined) flags.set(key, inline);
    else if (next !== undefined && !next.startsWith('--')) {
      flags.set(key, next);
      i += 1;
    } else flags.set(key, true);
  }
  return { command, flags };
}

function flag(flags: Map<string, string | true>, name: string, fallback: string): string {
  const value = flags.get(name);
  return typeof value === 'string' ? value : fallback;
}

// ---------------------------------------------------------------------------
// prepare
// ---------------------------------------------------------------------------

function prepare(): void {
  if (!existsSync(TRANSCRIPTS)) throw new Error(`Transcripts not found at ${TRANSCRIPTS}`);
  const lines = readFileSync(TRANSCRIPTS, 'utf8').split(/\r?\n/);

  const corpus: CorpusVideo[] = VIDEOS.map((video) => {
    const raw = lines[video.line - 1];
    if (!raw) throw new Error(`Oversimplified.txt has no line ${video.line} (${video.id})`);
    const cleaned = cleanTranscript(stripAds(raw, video));
    const segments = segmentText(cleaned, SEGMENT_WORDS).map((text, index) => ({
      id: `${video.id}__${index}`,
      index,
      text,
      words: countWords(text),
    }));
    return {
      id: video.id,
      title: video.title,
      split: video.split,
      rawWords: countWords(raw),
      words: countWords(cleaned),
      segments,
    };
  });

  writeJson(CORPUS, corpus);

  console.log('\nVideo                              Split   Words (raw → no ads)   Segments');
  for (const v of corpus) {
    console.log(
      `${v.title.padEnd(34)} ${v.split.padEnd(6)}  ${String(v.rawWords).padStart(5)} → ${String(v.words).padEnd(5)}` +
        `           ${v.segments.length}`,
    );
  }
  const count = (split: Split): string => {
    const vids = corpus.filter((v) => v.split === split);
    const punic = vids.filter((v) => v.id.startsWith('punic')).length;
    return `${vids.length} videos (${punic} Punic), ${vids.reduce((a, v) => a + v.segments.length, 0)} segments`;
  };
  console.log(`\nTrain: ${count('train')}`);
  console.log(`Test:  ${count('test')}`);
  console.log(`\nWrote ${CORPUS}`);
}

// ---------------------------------------------------------------------------
// metrics (free)
// ---------------------------------------------------------------------------

function metrics(): void {
  const corpus = loadCorpus();
  const profile = trainProfile(corpus);
  writeJson(resolve(OUT, 'profile.train.json'), profile);

  const distances = (split: Split): number[] =>
    corpus.filter((v) => v.split === split).flatMap((v) => v.segments.map((s) => styleDistance(measure(s.text), profile)));

  const exemplarV2 = measure(proseOnly(EXEMPLARS_V2));
  const exemplarV1 = measure(proseOnly(EXEMPLARS_V1));
  const testMetrics = corpus.filter((v) => v.split === 'test').flatMap((v) => v.segments.map((s) => measure(s.text)));
  const testMean = buildProfile(testMetrics).mean;

  console.log(`\nReference profile built from ${profile.samples} train segments.\n`);
  console.log(
    `${'Metric'.padEnd(54)} ${'Train ref'.padStart(9)} ${'Test ref'.padStart(9)} ${'v2 examples'.padStart(12)} ${'v1 examples'.padStart(12)}`,
  );
  for (const name of METRIC_NAMES) {
    console.log(
      `${METRIC_LABELS[name].padEnd(54)} ${fmt(profile.mean[name]).padStart(9)} ${fmt(testMean[name]).padStart(9)} ` +
        `${fmt(exemplarV2[name]).padStart(12)} ${fmt(exemplarV1[name]).padStart(12)}`,
    );
  }

  console.log('\nStyle distance from the train reference (mean |z| across metrics; lower = closer)');
  console.log(`  Train transcripts (in-sample)      ${fmt(mean(distances('train')), 2)}`);
  console.log(`  Test transcripts  (real, held out) ${fmt(mean(distances('test')), 2)}   <- the realistic target`);
  console.log(`  v2 worked examples                 ${fmt(styleDistance(exemplarV2, profile), 2)}`);
  console.log(`  v1 worked examples                 ${fmt(styleDistance(exemplarV1, profile), 2)}`);
  console.log(
    '\nThese are surface statistics: sentence shape, questions, direct address, fact density. ' +
      'They cannot tell whether a joke is funny. The judge model does that in a real run.',
  );
}

// ---------------------------------------------------------------------------
// run
// ---------------------------------------------------------------------------

interface SegmentResult {
  segmentId: string;
  video: string;
  referenceWords: number;
  candidateWords: number;
  scores: JudgeVerdict['scores'];
  overall: number;
  styleDistance: number;
  metrics: Metrics;
  copiedRuns: string[];
  strengths: string[];
  gaps: string[];
  verdict: string;
}

async function run(flags: Map<string, string | true>): Promise<void> {
  const split = flag(flags, 'split', 'train') as Split;
  if (split !== 'train' && split !== 'test') throw new Error('--split must be train or test');
  const mock = flags.has('mock');
  const label = flag(flags, 'label', mock ? `mock-${split}` : `${split}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}`);
  const perVideo = Number(flag(flags, 'per-video', '2'));
  const limit = Number(flag(flags, 'limit', '0'));

  const config = getConfig();
  const genModelName = flag(flags, 'gen-model', config.OPENAI_MODEL);
  const judgeModelName = flag(flags, 'judge-model', 'gpt-5.4-mini');
  const outlineModelName = flag(flags, 'outline-model', 'gpt-5.4-mini');

  const meter = new Meter();
  let generator: TextModel;
  let outliner: TextModel;
  let judge: JudgeModel;

  if (mock) {
    generator = new MockTextModel(genModelName, meter);
    outliner = new MockTextModel(outlineModelName, meter);
    judge = new MockJudgeModel(judgeModelName, meter);
  } else {
    if (!config.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not set. Add it to .env, or pass --mock.');
    const client = new OpenAI({ apiKey: config.OPENAI_API_KEY, maxRetries: 0, timeout: 300_000 });
    generator = new OpenAITextModel(genModelName, client, meter);
    outliner = new OpenAITextModel(outlineModelName, client, meter);
    judge = new OpenAIJudgeModel(judgeModelName, client, meter);
  }

  const corpus = loadCorpus();
  const profile = trainProfile(corpus);
  const allTranscriptGrams = ngramSet(corpus.flatMap((v) => v.segments.map((s) => s.text)).join('\n'), COPY_NGRAM);

  let selected = corpus
    .filter((v) => v.split === split)
    .flatMap((v) => spreadPick(v.segments.length, perVideo).map((i) => ({ video: v, segment: v.segments[i] as Segment })));
  if (limit > 0) selected = selected.slice(0, limit);

  const runDir = resolve(OUT, 'runs', label, split);
  const instructions = generatorInstructions();
  const promptHash = createHash('sha256').update(instructions).digest('hex').slice(0, 12);
  writeText(resolve(OUT, 'runs', label, 'voice.snapshot.txt'), instructions);

  console.log(
    `\n${mock ? 'MOCK ' : ''}run "${label}" — ${split}, ${selected.length} segments, prompt ${promptHash}\n` +
      `  generator ${genModelName} · judge ${judgeModelName} · outliner ${outlineModelName}\n`,
  );

  const results: SegmentResult[] = [];
  for (const [n, { video, segment }] of selected.entries()) {
    process.stdout.write(`  [${n + 1}/${selected.length}] ${segment.id} ... `);

    // Outlines are cached per segment and per mode: a real outline is paid for
    // once and reused by every later round, which keeps the comparison fair.
    const outlinePath = resolve(OUT, 'outlines', `${segment.id}.${mock ? 'mock' : 'real'}.txt`);
    let outline: string;
    if (existsSync(outlinePath)) {
      outline = readFileSync(outlinePath, 'utf8');
    } else {
      outline = await outliner.complete(OUTLINE_INSTRUCTIONS, outlineInput(video.title, segment.text), 500);
      writeText(outlinePath, outline);
    }

    const candidate = await generator.complete(
      instructions,
      generatorInput(video.title, outline, segment.words),
      Math.round(segment.words * 1.35) + 2000,
    );
    const candidateProse = candidate.replace(/^\[MOCK OUTPUT[^\n]*\n/, '');
    const candidateMetrics = measure(candidateProse);
    const copiedRuns = sharedNgrams(candidateProse, allTranscriptGrams, COPY_NGRAM);

    const verdict = await judge.judge(JUDGE_INSTRUCTIONS, judgeInput(video.title, segment.text, candidate), {
      candidateMetrics,
      profile,
    });

    const result: SegmentResult = {
      segmentId: segment.id,
      video: video.title,
      referenceWords: segment.words,
      candidateWords: countWords(candidateProse),
      scores: verdict.scores,
      overall: weightedOverall(verdict.scores),
      styleDistance: styleDistance(candidateMetrics, profile),
      metrics: candidateMetrics,
      copiedRuns,
      // Held-out discipline: test critiques are never stored, so they can
      // never be read and folded back into the prompt.
      strengths: split === 'test' ? [] : verdict.strengths,
      gaps: split === 'test' ? [] : verdict.gaps,
      verdict: split === 'test' ? '' : verdict.verdict,
    };
    results.push(result);
    writeJson(resolve(runDir, `${segment.id}.json`), { ...result, outline, candidate });
    console.log(`overall ${fmt(result.overall)} · distance ${fmt(result.styleDistance, 2)}${copiedRuns.length ? ` · COPIED ${copiedRuns.length}` : ''}`);
  }

  const summary = {
    label,
    split,
    mock,
    promptHash,
    models: { generator: genModelName, judge: judgeModelName, outliner: outlineModelName },
    segments: results.length,
    overall: mean(results.map((r) => r.overall)),
    scores: Object.fromEntries(JUDGE_SCORE_NAMES.map((k) => [k, mean(results.map((r) => r.scores[k]))])),
    styleDistance: mean(results.map((r) => r.styleDistance)),
    copiedSegments: results.filter((r) => r.copiedRuns.length > 0).length,
    costUsd: meter.totalUsd(),
  };
  writeJson(resolve(runDir, 'summary.json'), summary);

  const report = [
    `# Style run: ${label} (${split}${mock ? ', MOCK' : ''})`,
    '',
    `Prompt ${promptHash} · ${results.length} segments · generator ${genModelName} · judge ${judgeModelName}`,
    '',
    `Weighted overall: **${fmt(summary.overall, 2)} / 10** · style distance ${fmt(summary.styleDistance, 2)} · ` +
      `segments with copied runs: ${summary.copiedSegments}`,
    '',
    '| Dimension | Mean |',
    '| --- | --- |',
    ...JUDGE_SCORE_NAMES.map((k) => `| ${k} | ${fmt(summary.scores[k] ?? 0, 2)} |`),
    '',
    ...(split === 'test'
      ? ['Test split: critiques are withheld by design.']
      : [
          '## Gaps, by segment',
          '',
          ...results.flatMap((r) => [`### ${r.segmentId}`, '', ...r.gaps.map((g) => `- ${g}`), '']),
        ]),
    '## Cost',
    '',
    '```',
    meter.report(),
    '```',
  ].join('\n');
  writeText(resolve(runDir, 'report.md'), report);

  console.log(`\n  Weighted overall ${fmt(summary.overall, 2)} / 10   style distance ${fmt(summary.styleDistance, 2)}`);
  console.log(`  ${JUDGE_SCORE_NAMES.map((k) => `${k} ${fmt(summary.scores[k] ?? 0)}`).join(' · ')}`);
  console.log(`\n  ${mock ? 'Projected cost if this run were real' : 'Cost'}:\n${meter.report()}`);
  console.log(`\n  Report: ${resolve(runDir, 'report.md')}`);
  printSpend();
}

/**
 * Running total of real money spent, read back from every non-mock run's
 * summary so it cannot drift from what the runs actually recorded.
 */
function printSpend(): void {
  const runsDir = resolve(OUT, 'runs');
  if (!existsSync(runsDir)) return;
  const rows: { label: string; split: string; cost: number }[] = [];
  for (const label of readdirSync(runsDir)) {
    for (const split of ['train', 'test', 'experiment']) {
      const path = resolve(runsDir, label, split, 'summary.json');
      if (!existsSync(path)) continue;
      const summary = JSON.parse(readFileSync(path, 'utf8')) as { mock: boolean; costUsd: number };
      if (!summary.mock) rows.push({ label, split, cost: summary.costUsd });
    }
  }
  const total = rows.reduce((sum, r) => sum + r.cost, 0);
  console.log('\n  SPENT SO FAR (all real runs)');
  for (const r of rows) console.log(`    ${`${r.label} (${r.split})`.padEnd(24)} $${r.cost.toFixed(3)}`);
  console.log(`    ${'TOTAL'.padEnd(24)} $${total.toFixed(3)}`);
}

// ---------------------------------------------------------------------------
// compare (free)
// ---------------------------------------------------------------------------

function compare(flags: Map<string, string | true>): void {
  const split = flag(flags, 'split', 'test');
  const read = (label: string): Record<string, unknown> & { scores: Record<string, number> } => {
    const path = resolve(OUT, 'runs', label, split, 'summary.json');
    if (!existsSync(path)) throw new Error(`No summary for run "${label}" on ${split}`);
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown> & { scores: Record<string, number> };
  };
  const a = read(flag(flags, 'a', ''));
  const b = read(flag(flags, 'b', ''));
  const row = (name: string, x: number, y: number, lowerIsBetter = false): string => {
    const delta = y - x;
    const better = lowerIsBetter ? delta < 0 : delta > 0;
    return `  ${name.padEnd(16)} ${fmt(x, 2).padStart(6)} → ${fmt(y, 2).padEnd(6)} ${delta === 0 ? '' : better ? '▲' : '▼'} ${delta >= 0 ? '+' : ''}${fmt(delta, 2)}`;
  };
  console.log(`\n${a['label']} → ${b['label']} (${split})\n`);
  console.log(row('overall', a['overall'] as number, b['overall'] as number));
  for (const k of JUDGE_SCORE_NAMES) console.log(row(k, a.scores[k] ?? 0, b.scores[k] ?? 0));
  console.log(row('style distance', a['styleDistance'] as number, b['styleDistance'] as number, true));
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  switch (command) {
    case 'prepare':
      prepare();
      break;
    case 'metrics':
      metrics();
      break;
    case 'run':
      await run(flags);
      break;
    case 'spend':
      printSpend();
      break;
    case 'compare':
      compare(flags);
      break;
    default:
      console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]);
  }
}

main().catch((error: unknown) => {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

