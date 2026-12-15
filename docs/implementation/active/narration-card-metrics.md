# Narration card metrics (Narration Goals)

**Status:** Planning. No code changes. Decisions ND-01 to ND-11 agreed with the author on 15 December 2026; open questions below. The Opened Take repair (OT tickets) is a prerequisite and comes first.
**Branch:** `feature/narration-card-metrics`, from `feature/narration-vtt-wp05` @ `caac813` (includes the Narration Follow repair).
**Updated:** 15 December 2026

## Execution contract

- **Goal:** while the Narration pane is open, the top-strip goal cards show narration progress instead of writing progress. The narrator sees how much of the book is recorded, daily progress over time, and live spoken pace against a goal.
- **Read first:** this file; `agents/AudioVoiceAgent.md`; `agents/FeatureWorkAgent.md`; `agents/PersistenceAgent.md` before adding `narrationTargetState`; `features.md` Feature 04 (bounded).
- **Non-goals:** changing or removing any Writing Goals behaviour, data or cards; adding metrics to the right-hand Narration Console; items D–G below.
- **Order:** OT repair (Opened Take) → narration goals state and capture → strip cards and Narration Goals window → backfill of older takes.

## Agreed decisions

| ID | Decision |
| --- | --- |
| ND-01 | Narration mode (Narration pane open) replaces the top-strip writing cards with narration cards in the same positions. Writing cards, their data and behaviour are untouched and return when the pane is left. |
| ND-02 | The Session tracker slot becomes **Narration Pace**: its indicator shows live spoken words per minute against the configured pace goal, in the same visual style as the session tracker. |
| ND-03 | The top-chrome **Writing Goals** button reads **Narration Goals** in narration mode and opens a Narration Goals settings window modelled on the Writing Goals window. |
| ND-04 | Default pace goal: **155 words per minute** (about 9,300 words per finished hour). |
| ND-05 | No new metrics or meters in the right-hand Narration Console. Narration metrics live in the strip cards. |
| ND-06 | Coverage markers in the manuscript tree (D) are left out for now. |
| ND-07 | Audio levels (E), mic-time and break reminders (F), and accuracy (G) are benched; see Benched features. |
| ND-08 | Statistics are captured by a service while the narrator speaks and recorded **once per take** when it is finalized. Nothing is recomputed when the project or audio loads. Existing live measurements are reused. |
| ND-09 | **Coverage counts.** A take adds only manuscript words not already covered by an earlier take. Retakes add nothing on any day, even when the original take was recorded long ago. A partially overlapping take adds only its uncovered part. |
| ND-10 | Newly covered words are added to that day's entry in a narration history, stored like the writing word history, so the narrator can see progress over time. Daily Narration and the finish projection read this history. |
| ND-11 | Older takes are counted once, when narration goals are first enabled for a project. Takes are processed in recording order and newly covered words are credited to each take's recording day. A version flag prevents reprocessing. The work runs in small idle-time batches. |

## Proposed cards (narration mode)

| Writing card | Narration card | Content |
| --- | --- | --- |
| Word Target | Narration Target | Covered words / target words, percentage, words remaining. |
| Daily target | Daily Narration | Words newly covered today / daily goal. |
| Session tracker | Narration Pace | Live spoken wpm vs pace goal (default 155); time on mic this session. |
| Days to release | Finish Projection | Days to finish at recent narration pace; estimated finished runtime. |

## Data ownership (draft)

- **Project-scoped preference / semantic progress:** `projectSettings.narrationTargetState`: goals (target, daily goal, pace goal), daily coverage history, backfill version flag, and per-scene covered ranges. Kept separate from `writingTargetState`. Save/Save As/reopen/relocation/migration rules are to be defined with `PersistenceAgent.md` before implementation.
- **Per-take metrics:** a metrics block on each saved take record (`workspace.voiceRecordings`): narrated words, newly covered words, spoken words, active speaking time, average wpm, covered span. Written once at take finalization.
- **Live only (not stored):** the rolling spoken wpm shown on Narration Pace while recording.

## Open questions (work through one at a time)

1. **Deleting a take:** (a) coverage is permanent; (b) deleting removes coverage from the total but past days stay; (c) deleting removes it from the total and from history. *(Asked; not yet answered.)*
2. **Narration Target denominator:** whole manuscript word count (live), or a configurable target?
3. **Daily goal unit:** words narrated or minutes recorded?
4. **Scene/chapter statistics (former item C):** given ND-05, drop them, or show them in the Opened Take / take list instead? The Opened Take window already counts words; see OT findings.
5. **Manuscript edits after narration:** when covered text is edited, does coverage stay, shrink to the unchanged words, or flag the passage for re-recording?
6. **Pace band:** single goal (155) with a tolerance colour band (for example ±10 wpm), or separate minimum and maximum?

## Benched features

These are recorded so they can be revisited. Nothing is implemented.

- **BENCHED — E. Audio levels:** a live peak/loudness meter and room-noise reading compared with common audiobook submission levels. Needs new microphone analysis (Web Audio analyser) that the current capture path does not provide. Revisit after narration cards ship.
- **BENCHED — F. Mic-time and break reminder:** time on mic today and an optional break reminder every 45–60 minutes. Revisit with the session data from Narration Pace.
- **BENCHED — G. Accuracy:** skipped and misread words per take from alignment against the manuscript. Depends on reliable word-level alignment (see OT-2/OT-3). Revisit after the Opened Take repair.
- **Left out — D. Coverage markers in the manuscript tree:** narrated/partly narrated/not started badges. Not benched work; simply not planned now.

## Prerequisite: Opened Take repair (audit, 15 December 2026)

Scope: `apps/editor/public/features/narration/narration-recording-review-service.js` (model and render), its shell handlers in `apps/editor/public/app.js` (review selection, seek and DOM sync, about lines 12580–12890 and 13264–13480), and `narration-recording-alignment-service.js` (word timings). Not yet run against a reproduction; findings come from code reading, confirmed against the author's screenshot.

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| OT-1 | High (reported bug) | Dragging across the waveform never highlights transcript words. A waveform selection carries only manuscript offsets (no word indexes), but transcript word records have no offsets, so `isTranscriptWordSelected` returns false for every word. The single highlighted word is the playback cursor, which `applyNarrationRecordingReviewSelection` moves to the selection start. | review service `createTranscriptWordRecords` (no offsets), `isTranscriptWordSelected`; app.js `selectNarrationRecordingReviewWaveformRange`, `applyNarrationRecordingReviewSelection` |
| OT-2 | High | Time and manuscript text are mapped linearly by proportion (`resolveReviewOffsetsFromTimeRange`, `resolveReviewTimeRangeFromOffsets`). Pauses and pace changes shift the result, so **Re-record selection can target the wrong manuscript words**, for both waveform and word selections. | review service, lines ~820–872 |
| OT-3 | High | Aligned word timings are all-or-nothing: a single token mismatch, a count shortfall or a hash mismatch discards every timing and the whole take falls back to evenly spaced duration estimates. The cursor, word seeking and selection then drift. | alignment service `resolveNarrationRecordingAlignedWordTimings` |
| OT-4 | Medium | The words shown are the raw live recognizer transcript (lowercase, unpunctuated, including misrecognitions), not manuscript text. The Whisper clean-up transcript is stored but never displayed (`applyNarrationCleanupTranscriptToRecord` keeps the live transcript). The whole take is shown under one "Line N" heading. | take service; review `createMatchedTranscriptLines` |
| OT-5 | Medium | Every playback update rebuilds the full model (transcript split, hash, alignment resolution, manuscript lines) and replaces the waveform panel's `outerHTML` and the transcript's `innerHTML`. Cost grows with take length. A drag during playback loses its target: the detached element measures zero width, so the selection end snaps to the window start. The zoom slider is also replaced while it is being dragged. State-change events additionally re-render the whole manuscript and console panels. | app.js `syncNarrationRecordingReviewDom`, `handleVoiceRecordingPlaybackStateChange` |
| OT-6 | Medium | When zoomed in, the visible window re-centres on the cursor on every update, so the waveform moves under the pointer during playback or dragging. Making a selection moves the cursor, so the view jumps. | review `createNarrationReviewWaveformModel` |
| OT-7 | Medium | No live drag feedback: there is no pointer-move handler, so the selection appears only on release. | app.js gesture handlers (pointerdown/up/cancel only) |
| OT-8 | Medium | The review service has its own copy of the block-range logic, joining `scene.blocks` with blank lines. It is exposed to the stale-blocks problem fixed for Follow (`resolveNarrationFollowBlockSource`), falls back to the first block for an unknown `blockId`, and allows offsets beyond the scene length. | review `resolveRecordingSceneRange`, `createSceneBlockRanges` |
| OT-9 | Low | Shift-click selection only grows (it is unioned with the previous selection). A plain click doesn't clear it, and there is no way to shrink or clear it except closing the take. | app.js `selectNarrationRecordingReviewWordRange` |
| OT-10 | Low | Dead code: `renderMatchedManuscriptFallbackHTML` and `createManuscriptWordRecordsForLine` are never called. | review service |
| OT-11 | Low | Accessibility: the waveform is a single button with no keyboard selection, and every transcript word is a separate button (hundreds of tab stops on long takes). | review render functions |

**Proposal:** `narration-take-word-map.md` sets out the recommended timing register (TWM tickets), the engine comparison and the external project audit. It also traces OT-3 and the host crash to one cause: the whole-take base64 word-timing request.

**Suggested repair direction (for discussion):** build one per-take word map at alignment time that links each transcript word to its audio time and manuscript offsets (reusing the Follow aligner). Drive selection, cursor, highlighting and re-record ranges from that map instead of linear proportions, and store it with the take. During playback, update only the cursor and highlight classes, without re-rendering. The same word map then supplies the per-take metrics in ND-08.
