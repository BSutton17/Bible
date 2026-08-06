import type { ChapterCompanion } from '@bible/shared';

import { CharacterCard, DebateCard, KeyVerseCard, LocationCard, ObjectCard } from './Asides';
import { SectionBody } from './SectionBody';
import { formatRange, type VerseRange } from './types';

/**
 * The companion column.
 *
 * Each section is anchored to a verse range that the reader can tap to jump
 * into the text. Character and location introductions are placed beside the
 * section they belong to rather than collected at the end, so context arrives
 * exactly when it is needed instead of requiring a detour.
 */
export function CompanionPane({
  companion,
  activeRange,
  onSelectRange,
}: {
  companion: ChapterCompanion;
  activeRange: VerseRange | null;
  onSelectRange: (start: number, end: number) => void;
}) {
  return (
    <div className="pane">
      <div className="pane__header">
        <h2 className="pane__title">{companion.title}</h2>
      </div>

      {companion.recap && (
        <p className="recap">
          <span className="recap__label">Previously</span>
          {companion.recap}
        </p>
      )}

      <p className="hook">{companion.hook}</p>

      {companion.sensitiveContent.present && companion.sensitiveContent.note && (
        <div className="heads-up" role="note">
          <strong>Heads up.</strong> {companion.sensitiveContent.note}
        </div>
      )}

      <p className="overview">{companion.overview}</p>

      {companion.sections.map((section) => {
        const active =
          activeRange?.start === section.startVerse && activeRange.end === section.endVerse;

        // Anything anchored inside this section belongs beside it.
        const characters = companion.characterIntros.filter(
          (intro) =>
            intro.anchorVerse >= section.startVerse && intro.anchorVerse <= section.endVerse,
        );
        const locations = companion.locationIntros.filter(
          (intro) =>
            intro.anchorVerse >= section.startVerse && intro.anchorVerse <= section.endVerse,
        );
        const objects = companion.objectIntros.filter(
          (intro) =>
            intro.anchorVerse >= section.startVerse && intro.anchorVerse <= section.endVerse,
        );
        const debates = companion.debateNotes.filter(
          (note) => note.anchorVerse >= section.startVerse && note.anchorVerse <= section.endVerse,
        );

        return (
          <section
            key={`${section.startVerse}-${section.endVerse}`}
            className={`companion-section${active ? ' companion-section--active' : ''}`}
          >
            <div className="companion-section__head">
              <button
                type="button"
                className="range-link"
                onClick={() => onSelectRange(section.startVerse, section.endVerse)}
                aria-label={`Read verses ${formatRange(section.startVerse, section.endVerse)}`}
              >
                {formatRange(section.startVerse, section.endVerse)}
              </button>
              <h3 className="companion-section__heading">{section.heading}</h3>
            </div>

            <SectionBody
              body={section.body}
              quotes={section.quotes}
              onSelectRange={onSelectRange}
            />

            {characters.map((intro) => (
              <CharacterCard key={intro.name} intro={intro} />
            ))}
            {locations.map((intro) => (
              <LocationCard key={intro.name} intro={intro} />
            ))}
            {objects.map((intro) => (
              <ObjectCard key={intro.name} intro={intro} />
            ))}
            {debates.map((note) => (
              <DebateCard key={note.topic} note={note} />
            ))}
          </section>
        );
      })}

      {companion.keyVerses.length > 0 && (
        <section className="companion-extra">
          <h3 className="companion-extra__heading">Verses worth sitting with</h3>
          {companion.keyVerses.map((verse) => (
            <KeyVerseCard
              key={`${verse.startVerse}-${verse.endVerse}`}
              verse={verse}
              onSelect={onSelectRange}
            />
          ))}
        </section>
      )}

      {companion.crossReferences.length > 0 && (
        <section className="companion-extra">
          <h3 className="companion-extra__heading">Connections</h3>
          <ul className="connections">
            {companion.crossReferences.map((reference, index) => (
              <li key={index}>
                <a
                  className="connections__ref"
                  href={`/read/${reference.bookId}/${reference.chapter}`}
                >
                  {reference.bookId.replace(/-/g, ' ')} {reference.chapter}:
                  {formatRange(reference.startVerse, reference.endVerse)}
                </a>
                <span className="connections__note">{reference.note}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="closing">{companion.closing}</p>
    </div>
  );
}
