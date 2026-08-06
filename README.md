# Bible Companion

An AI-powered companion for reading Scripture. Not a replacement for the Bible — a
guide that walks beside it, explaining history, culture, people, and places so that
readers who have started the Bible before and stopped can actually finish.

## Getting started

```bash
npm install
npm run ingest          # downloads WEB + KJV, ~1 minute, writes data/bible/
npm test                # 47 tests, no network or API key needed
npm run dev             # web app on :5173
npm run dev:api         # API on :8787
```

To generate companions, copy `.env.example` to `.env` and add an OpenAI key.
Reading already-generated companions never needs one.

```bash
npm run generate --workspace=@bible/api -- "John 3"
npm run generate --workspace=@bible/api -- "Genesis 5" --force
npm run generate --workspace=@bible/api -- "Judges 19" --json > out.json
```

## Layout

```
packages/shared     Canon data, reference parsing, the AI contract, validators.
                    Shared by the web app, the API, and the ingestion tool.
apps/api            Generation pipeline, prompt registry, storage, HTTP API.
apps/web            React reader.
tools/ingest        Downloads and normalizes public-domain Scripture.
data/               Ingested text and generated companions. Gitignored.
```

## Storage

MongoDB Atlas when `MONGODB_URI` is set, the filesystem otherwise. The choice is
made in [storage.ts](apps/api/src/storage.ts) and nothing above it can tell the
difference — `ChapterRepository` and `CompanionStore` are the only interfaces
involved.

The filesystem fallback is not a leftover. It keeps `npm test`, CI, and a fresh
clone working with no database, no credentials, and no network, which matters
because the test suite covers the validator and the repair loop — the parts most
worth running on every commit.

```bash
# one-time setup, in order
npm run ingest                                        # fetch text to disk
npm run db:check --workspace=@bible/api               # verify Atlas connection
npm run push:scripture --workspace=@bible/api         # upload text to Atlas
```

`db:check` exists because Atlas connection failures are almost always one of
three things — a rotated password, an IP missing from the access list, or a URI
without the database name — and a generic driver timeout points at none of them.

**Collections**

| Collection | Holds | `_id` |
| --- | --- | --- |
| `chapters` | Scripture text | `translation/book/chapter` |
| `companions` | Generated companions | `fingerprint/model/translation/book/chapter` |
| `companion_versions` | Superseded companions | the above, plus a timestamp |

`_id` carries the full identity rather than a generated ObjectId, so every read
is a primary-key lookup and it is structurally impossible to hold two companions
for the same chapter, translation, model, and prompt.

Regeneration is **non-destructive** — the previous companion is copied to
`companion_versions` first. A good companion is expensive and not reproducible;
the model will not write the same chapter twice.

### Security

Give the application's database user `readWrite` on the one database, never
Atlas Admin. A credential that leaks should not be able to drop the cluster.
Rotate immediately if a connection string is ever pasted somewhere it shouldn't
be, and keep `.env` out of git (it already is).

## How it works

### Scripture text

Two public-domain translations — the **World English Bible** (modern English) and the
**KJV** — are fetched, normalized, and written as one JSON file per chapter. Both are
public domain, so they can be bundled, cached, and served without licensing risk.
Licensed translations plug in behind `TranslationSource` without touching anything
downstream.

Ingestion also generates `packages/shared/src/canon/verseCounts.generated.ts`. Those
counts are **derived from the actual text**, never typed by hand, because they are what
the output validator checks every generated verse range against. They are stored per
translation: WEB has 31,095 verses and the KJV has 31,102, and validating a WEB
companion against KJV numbering would reject correct output.

### The AI contract

The model returns **structured data, not prose**. Sections carry integer verse ranges so
the app can make them tappable; character introductions are their own records so a
returning reader's can be collapsed; debate levels are a graded field so genuine
scholarly disagreement renders consistently instead of depending on how a particular
generation happened to phrase it.

`ChapterCompanionSchema` constrains *shape*. `validateChapterCompanion` constrains
*meaning* — and it is the most important safety net in the product:

- Sections must tile the chapter exactly: start at verse 1, end at the last verse,
  ascend, never overlap, never leave a gap.
- Every anchor points at a verse that exists in this chapter.
- Cross references resolve to passages that actually exist.
- No HTML, markdown links, or URLs anywhere in the payload.
- Contested topics (`moderate` / `high`) must carry at least two viewpoints.
- Every inline quote's text appears character-for-character in its section body, and
  cites verses inside that section.

That last one is what makes quoted Scripture visually distinct. The model supplies the
quoted substring plus its verse range; the renderer finds that substring and underlines
and links it. A quote the renderer cannot locate is a quote the reader never sees marked
as Scripture — which is precisely the signal separating the retelling from the text it is
retelling — so a mismatch is a hard error.

Errors block publication and are handed back to the model as a repair instruction naming
the exact arithmetic problem. Warnings ship. **Nothing that fails validation is ever
persisted** — a cached companion with a broken verse range would send readers to the
wrong Scripture indefinitely.

### Generation

```
cache lookup → build request → generate → validate → repair (≤2) → persist
```

Repairs continue the conversation via `previous_response_id` rather than resending the
whole prompt stack, so a fix costs a fraction of a fresh generation and preserves wording
that was already good.

Companions are cached by a **content fingerprint of the prompt stack**, not a version
label. Change one word of any prompt and the fingerprint changes, so stale companions
stop matching and regenerate automatically. Nobody has to remember to bump a number.

The economics matter here: the canon is a fixed 1,189 chapters, and Genesis 1's companion
is identical for every reader. Each chapter is generated roughly once, ever. Everything
reader-specific — progress, which characters they have met, callbacks to what they read
last week — is composed on top at request time rather than baked in.

## The prompts

Five layers, sent in this order:

| File | Owns | Source |
| --- | --- | --- |
| `system.v1.ts` | **Who** the companion is | Authoritative, verbatim |
| `developer.v1.ts` | **How** it works — workflow, pacing, debate handling | Authoritative, verbatim |
| `styleGuide.v1.ts` | **What the writing sounds like** | Authoritative, verbatim |
| `exemplars.v1.ts` | Worked examples of the voice | Adapted — see below |
| `outputContract.v1.ts` | The JSON bridge | Engineering-owned |

All five live in `apps/api/src/ai/prompts/`.

The split is deliberate. The first three are about craft and belong to whoever owns the
editorial voice; the output contract is about machine format and belongs to engineering.
Mixing them means every schema change turns into a rewrite of the writing guidance. Rules
and exemplars are separate for a different reason: a rule can be revised in place, while a
bad exemplar has to be rewritten wholesale — and it teaches far more forcefully than a
bad rule.

**The three authoritative prompts are reproduced verbatim, line breaks included. Do not
reflow them** — the layout is part of the document, and `registry.test.ts` asserts on it.

### About the exemplars

The supplied examples were adapted, and the changes are enforced by tests:

- **Scripture excerpts removed.** They were New World Translation text, which is under
  copyright. Only the summaries — original work — are reproduced, so no licensed text
  enters the prompt.
- **Divine-name convention neutralized.** The source used "Jehovah" throughout. That
  rendering is strongly identified with one tradition, and an app whose stated purpose is
  to welcome every denomination cannot have it baked into the house voice by example.
- **Pasted footnote artifacts stripped** (`Let usx make man in our image,y`, `Hid'de*kel`).
- **Factual slips corrected**, and one bracketed placeholder written out properly, so the
  model sees a finished debate note rather than a note-to-self.
- **Engineer-facing asides removed.** The originals annotated their own technique
  ("Notice how…"). Left in, the model learns to narrate its method inside the reader's text.

### Caching

To revise a prompt, edit the string and leave the export name alone. Caching handles
itself — the fingerprint covers **all five layers**, exemplars included, since a change
there changes the voice.

Current stack: fingerprint `80d6d54f7e81`, ~9,400 tokens, byte-identical across all 1,189
chapters, which makes it an ideal cached prefix.

## Decisions worth knowing

- **Public domain first.** Zero licensing risk, works offline, no per-request cost. ESV
  or NIV can be added later as additional providers.
- **Local-first reader state.** Progress and streaks live in IndexedDB behind a
  repository interface, so a first-time reader meets no signup wall. Accounts swap the
  implementation, not the features.
- **Generation is a separate endpoint from reading.** `GET /api/companions` is cache-only
  and can never spend tokens, so a traffic spike cannot become an unbounded API bill.

## The reader

Two panes, linked in both directions. Tap a companion section's verse range and the
Scripture column scrolls to those verses and highlights them; tap a verse and the range
selects. Quoted Scripture inside the retelling is underlined and tappable — the model
supplies the quoted substring and its verses, and the client finds and wraps it, so the
app owns every link and no markup from the model ever reaches the DOM.

Character and location introductions render as collapsible cards beside the section they
belong to, rather than baked into the prose. That is what lets one generated chapter serve
both a first-time reader and someone who has already met Abraham four times.

Debate notes marked `moderate` or `high` render expanded by default. Hiding the fact that
respected scholars disagree behind a click would quietly make the app take a side.

On narrow screens the panes stack behind a segmented control, and tapping a verse range
brings Scripture forward automatically.

```bash
npm run dev:api   # :8787
npm run dev       # :5173  — proxies /api so there is one origin, no CORS
```

## Status

Phases 0–3 complete: workspace, canon, ingestion, the AI contract, validators, prompt
registry, generation pipeline, dev CLI, Atlas storage, and the reading experience.

Phase 4 — reading progress, the encountered-entity ledger, and the timeline — is next.
Only a handful of chapters have companions so far; every other chapter serves Scripture
with an empty state explaining how to generate one.
