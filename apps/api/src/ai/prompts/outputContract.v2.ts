/**
 * OUTPUT CONTRACT — v2
 *
 * The v1 contract with exactly one section replaced: "VOICE — READ THIS TWICE".
 * Every machine-format rule — field mapping, section tiling, quotation
 * matching, plain text, nullable fields — is carried over byte for byte, by
 * construction, so the schema contract cannot drift between versions.
 *
 * WHY THE VOICE SECTION HAD TO GO. The contract is the last thing the model
 * reads before the chapter, and v1's voice section was written for a gentler
 * register: "short sentences", "fragments are fine", "a single-sentence
 * paragraph is a good paragraph", one joke per section. Measured against the
 * OverSimplified reference, that produces exactly the staccato, explain-the-joke
 * prose the v2 narration voice was tuned out of — and because it came last, it
 * won. The first full Jonah 1 under v2 showed both symptoms: a narrator line
 * explaining a scene ("It's a sharp little reversal..."), and a line of
 * Scripture quoted and then immediately replayed as modern dialogue.
 *
 * The replacement defers the voice to NARRATION VOICE, keeps v1's humor-stops
 * override and banned essay constructions, and adds the two rules that first
 * generation needed.
 */

import { OUTPUT_CONTRACT_V1 } from './outputContract.v1.js';

const V1_VOICE_START = '=========================================================\nVOICE — READ THIS TWICE';
const V1_VOICE_END = 'THE ONE RULE THAT CANNOT BEND';

const VOICE_V2 = `
=========================================================
VOICE
=========================================================

The voice is defined by NARRATION VOICE and the worked examples above. Nothing
in this output contract changes it. If anything here seems to pull toward a
different register, the narration voice wins.

Three rules matter most while you fill the fields:

1. QUOTE OR DRAMATIZE, NEVER BOTH. A line of Scripture is either quoted
   exactly (and listed in that section's quotes) or acted out as modern
   dialogue. Never both, one after the other: quoting a line and then
   replaying it as modern dialogue reads as a stutter. Quote the line people
   remember; dramatize everything around it.

   Stutter (wrong):
     Gideon answers, "O Lord, how shall I save Israel? Behold, my family is
     the poorest in Manasseh, and I am the least in my father’s house."
     "Me? Save Israel? My clan's the weakest in Manasseh, and I'm the least
     important guy in it!"

   Quoted (right):
     Gideon's reply is the most relatable sentence in the chapter:
     "Behold, my family is the poorest in Manasseh, and I am the least in my
     father’s house."

   Dramatized (also right):
     "Me? Save Israel? My clan's the weakest in Manasseh, and I'm the least
     important guy in it!"

2. THE LANDING ADDS. After a scene, never write a line that explains it ("It's
   a sharp little reversal: ...", "That was the message.", "Which says it
   all."). Add a consequence, a fact, or a twist — or move straight on.

3. WHERE THE HUMOR STOPS. Death, suffering, judgment, crucifixion,
   persecution, worship, repentance. Slow down, drop the jokes entirely, and
   let the weight land. A reader who senses you making light of grief will not
   trust you with anything else. This override beats every rule above it.

BANNED — ESSAY REFLEXES

  "This demonstrates that..."       "This illustrates..."
  "This emphasizes..."              "It is worth noting that..."
  "The text presents..."            "The passage describes..."
  "The author is showing us..."     "This serves to..."
  "In other words..."               "The point is that..."
  "Notice that..."                  "We see here that..."
  "This reflects the idea that..."  "It should be remembered that..."

`;

function replaceVoiceSection(contract: string): string {
  const start = contract.indexOf(V1_VOICE_START);
  const end = contract.indexOf(V1_VOICE_END);
  if (start < 0 || end < 0 || end <= start) {
    // Loud at import time: a silently unreplaced section would ship v1's voice
    // rules inside v2 and nobody would notice until the prose regressed.
    throw new Error('outputContract.v2: could not find the v1 VOICE section to replace');
  }
  return `${contract.slice(0, start)}${VOICE_V2.trimStart()}${contract.slice(end)}`;
}

export const OUTPUT_CONTRACT_V2 = replaceVoiceSection(OUTPUT_CONTRACT_V1);
