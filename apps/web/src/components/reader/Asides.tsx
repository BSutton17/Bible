import type {
  CharacterIntro,
  DebateNote,
  KeyVerse,
  LocationIntro,
  ObjectIntro,
} from '@bible/shared';
import { useState } from 'react';

import { formatRange } from './types';

/**
 * The supporting cards that sit alongside the retelling.
 *
 * Character and location introductions are collapsible and start closed once
 * seen, because a reader meeting Abraham for the fifth time does not need his
 * biography again — but a reader who has forgotten who Abner was needs it on
 * demand, not never. Making them their own elements rather than baking them
 * into the prose is what allows that, and it is why one generated chapter can
 * serve both readers.
 */

function Disclosure({
  label,
  meta,
  children,
  defaultOpen = false,
}: {
  label: string;
  meta: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className={`aside${open ? ' aside--open' : ''}`}>
      <button
        type="button"
        className="aside__toggle"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <span className="aside__label">{label}</span>
        <span className="aside__meta">{meta}</span>
        <span className="aside__chevron" aria-hidden="true" />
      </button>
      {open && <div className="aside__body">{children}</div>}
    </div>
  );
}

export function CharacterCard({ intro }: { intro: CharacterIntro }) {
  return (
    <Disclosure label={intro.name} meta={intro.role}>
      <p className="prose">{intro.body}</p>
      <dl className="facts">
        <dt>What drives them</dt>
        <dd>{intro.motivation}</dd>
        <dt>Why remember them</dt>
        <dd>{intro.whyRemember}</dd>
      </dl>
      {intro.alsoKnownAs.length > 0 && (
        <p className="facts__note">Also called {intro.alsoKnownAs.join(', ')}</p>
      )}
    </Disclosure>
  );
}

export function LocationCard({ intro }: { intro: LocationIntro }) {
  return (
    <Disclosure label={intro.name} meta={intro.modernLocation}>
      <p className="prose">{intro.body}</p>
    </Disclosure>
  );
}

const OBJECT_KIND_LABEL: Record<ObjectIntro['kind'], string> = {
  object: 'Object',
  custom: 'Custom',
  practice: 'Practice',
  concept: 'Idea',
  measure: 'Measurement',
};

/**
 * Objects, customs, and practices get the same treatment as people and places.
 * A modern reader slides past an ephod or a birthright without noticing a whole
 * layer of meaning went by, and the surrounding prose cannot carry that weight
 * without stopping the story dead.
 */
export function ObjectCard({ intro }: { intro: ObjectIntro }) {
  return (
    <Disclosure label={intro.name} meta={OBJECT_KIND_LABEL[intro.kind]}>
      <p className="prose">{intro.body}</p>
      <dl className="facts">
        <dt>Why it matters</dt>
        <dd>{intro.whyItMatters}</dd>
      </dl>
    </Disclosure>
  );
}

const DEBATE_LABEL: Record<DebateNote['level'], string> = {
  very_low: 'Settled',
  low: 'Broad agreement',
  moderate: 'Some disagreement',
  high: 'Scholars genuinely differ',
};

export function DebateCard({ note }: { note: DebateNote }) {
  // Contested topics open by default. Hiding the fact that respected people
  // disagree behind a click would quietly make the app take a side.
  const contested = note.level === 'moderate' || note.level === 'high';

  return (
    <div className={`debate debate--${note.level}`}>
      <p className="debate__level">{DEBATE_LABEL[note.level]}</p>
      <h4 className="debate__topic">{note.topic}</h4>
      <p className="prose">{note.explanation}</p>
      {note.viewpoints.length > 0 && (
        <ul className="viewpoints">
          {note.viewpoints.map((viewpoint, index) => (
            <li key={index} className={contested ? 'viewpoint' : 'viewpoint viewpoint--minor'}>
              <span className="viewpoint__label">{viewpoint.label}</span>
              <span className="viewpoint__summary">{viewpoint.summary}</span>
              {viewpoint.heldBy && <span className="viewpoint__held">{viewpoint.heldBy}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function KeyVerseCard({
  verse,
  onSelect,
}: {
  verse: KeyVerse;
  onSelect: (start: number, end: number) => void;
}) {
  return (
    <blockquote className="key-verse">
      <button
        type="button"
        className="key-verse__range"
        onClick={() => onSelect(verse.startVerse, verse.endVerse)}
      >
        {formatRange(verse.startVerse, verse.endVerse)}
      </button>
      <p className="key-verse__quote">{verse.quote}</p>
      <footer className="key-verse__why">{verse.whyItMatters}</footer>
    </blockquote>
  );
}
