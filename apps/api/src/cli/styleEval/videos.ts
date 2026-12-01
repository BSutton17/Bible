/**
 * The reference corpus: which transcript is which, how it is split, and where
 * its sponsor segments are.
 *
 * The transcripts themselves live in Oversimplified.txt at the repo root, one
 * video per line. That file is copyrighted material supplied for local study
 * and is gitignored; nothing in this directory reproduces it.
 *
 * SPLIT. Whole series are held out rather than individual parts, so a running
 * gag set up in part one cannot leak into a test score through part two. Both
 * sides carry Punic War material, the period nearest the Bible.
 *
 * ADS. Every marker is matched exactly and the prepare step fails loudly if
 * one goes missing, so an edited transcript file cannot silently leave a
 * sponsor read inside the style reference.
 */

export type Split = 'train' | 'test';

export interface VideoSpec {
  /** 1-based line number in Oversimplified.txt. */
  line: number;
  id: string;
  title: string;
  split: Split;
  /** Remove everything from the start of the text through this marker. */
  openingAdEndsWith?: string;
  /** Remove from `start` through `end`, both inclusive. */
  midrollAds?: readonly { start: string; end: string }[];
  /** Remove from this marker to the end of the text. */
  closingAdStartsAt?: string;
}

export const VIDEOS: readonly VideoSpec[] = [
  {
    line: 1,
    id: 'amrev-1',
    title: 'The American Revolution, part 1',
    split: 'train',
    midrollAds: [
      { start: 'But hey, if you love Vikings so much', end: 'Columbus, time of his life, hammock.' },
    ],
  },
  {
    line: 2,
    id: 'amrev-2',
    title: 'The American Revolution, part 2',
    split: 'train',
    openingAdEndsWith: 'annual premium subscription!',
    closingAdStartsAt: 'Quick quiz! Name the most American thing',
  },
  {
    line: 3,
    id: 'civilwar-1',
    title: 'The American Civil War, part 1',
    split: 'test',
    openingAdEndsWith: 'Link in the description down below.',
    midrollAds: [
      { start: 'Did you use Nord VPN?', end: 'succession, fat man, and the union invasion into Virginia.' },
    ],
  },
  {
    line: 4,
    id: 'civilwar-2',
    title: 'The American Civil War, part 2',
    split: 'test',
    openingAdEndsWith: 'save money when you shop online.',
    midrollAds: [
      { start: 'Do you like honey?', end: 'Vicksburg, 4th of July, and the siege of Chattanooga.' },
    ],
  },
  {
    line: 5,
    id: 'napoleon-1',
    title: 'Napoleon, part 1',
    split: 'train',
    openingAdEndsWith: 'behind the scenes content.',
    midrollAds: [
      { start: "I can't, Sire.", end: 'Crossing the Alps, defeating the Austrians, and Europe at peace.' },
    ],
  },
  {
    line: 6,
    id: 'napoleon-2',
    title: 'Napoleon, part 2',
    split: 'train',
    openingAdEndsWith: 'start saving money when you shop online.',
    midrollAds: [
      {
        start: 'I need to start saving money!',
        end: 'making peace with the Russians, a Continental Blockade, and blowing up Copenhagen.',
      },
    ],
  },
  {
    line: 7,
    id: 'punic1-1',
    title: 'The First Punic War, part 1',
    split: 'test',
    openingAdEndsWith: "It's your choice.",
    midrollAds: [
      {
        start: "But I'll tell you what. If you're worried",
        end: 'the siege at Agrigentum, supply issues, and building a war fleet.',
      },
    ],
  },
  {
    line: 8,
    id: 'punic1-2',
    title: 'The First Punic War, part 2',
    split: 'test',
    midrollAds: [
      {
        start: "I'm such a noob",
        end: 'invading Africa, getting some booty and sending the Carthaginians packing.',
      },
    ],
    closingAdStartsAt: "Don't forget to play War Thunder",
  },
  {
    line: 9,
    id: 'punic2-1',
    title: 'The Second Punic War, part 1',
    split: 'train',
    openingAdEndsWith: 'I said go and buy it now!',
    midrollAds: [
      {
        start: 'Why? Well Hannibal, because I use NordVPN!',
        end: 'Carthaginian tears, a child of war, and the Carthaginian conquest of Spain.',
      },
    ],
  },
  {
    line: 10,
    id: 'punic2-2',
    title: 'The Second Punic War, part 2',
    split: 'train',
    openingAdEndsWith: "or I'll you know what.",
    midrollAds: [
      {
        start: '"For goodness sake." "What\'s wrong, sir?" "I\'m trying to order some pizza',
        end: 'Roman heads, a double consular army and a hothead.',
      },
    ],
  },
  {
    line: 11,
    id: 'punic2-3',
    title: 'The Second Punic War, part 3',
    split: 'train',
    openingAdEndsWith: 'so get it quick.',
    midrollAds: [
      {
        start: 'Privacy. Privacy, you say?',
        end: 'Hannibal contained, a young piece of hot Roman meat sent to lead the Roman armies in Spain.',
      },
    ],
  },
];

/**
 * Phrases that only ever appear in sponsor reads. Prepare refuses to emit a
 * segment matching one. Whole-word patterns, because "merch" is also the start
 * of "merchant ships", which the narration genuinely mentions.
 */
export const AD_TELLTALES: readonly RegExp[] = [
  /\bnord ?vpn\b/i,
  /\bincogni\b/i,
  /\bjoinhoney\b/i,
  /\bbrilliant\.org\b/i,
  /\bwar thunder\b/i,
  /\byoutooz\b/i,
  /\bmerch\b/i,
  /\bpromo code\b/i,
  /\blink in the description\b/i,
  /\blink below\b/i,
];
