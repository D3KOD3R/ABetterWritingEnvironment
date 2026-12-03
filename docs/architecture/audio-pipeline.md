# Audio Pipeline

Audio services will be job-driven and manuscript-anchor-aware.

## Current Responsibilities

- narration session creation
- alignment job tracking
- passage-linked session metadata
- Whisper follow-track adapter planning
- manuscript-style narration selection and recording controls
- low-overhead speech-tracker state for live takes

## Next Responsibilities

- microphone capture orchestration
- transcription jobs
- take storage linked to passages
- project-media sidecar pointers for saved voice takes
- resumable recording metadata
- mobile dictated-writing session orchestration, including offline capture recovery and transcript candidates
- handoff of accepted dictated prose to anchor-backed manuscript edit commands without confusing it with narration alignment

## Boundary

The audio pipeline consumes manuscript anchors and emits structured alignment results. It does not own editor rendering or manuscript identity, and it should not infer follow state from DOM layout or raw screen coordinates.

For the planned mobile companion, audio services may also produce reviewable transcript candidates for new prose. They must not append transcript text to a manuscript directly; accepted insertion belongs to the canonical manuscript command and persistence path defined in [MobileFriendlyArchitecture](./mobile-friendly-architecture.md).

## Live dictation manuscript integration

`services/audio/browser/listening-session.js` owns one physical capture epoch; `capture-lifecycle.js` owns VAD, pre-roll, silence/inactivity clocks and logical segment boundaries. `segment-router.js` serializes recognition, finalization, protected recording publication and acknowledgement. Providers receive sequential segment-local PCM and do not control microphone ownership.

A same-scene collapsed click during capture creates a new ephemeral insertion anchor. The lifecycle seals accepted audio at its latest sample under the old anchor and sends subsequent frames to the new one, without restarting the microphone or resetting inactivity. Unconfirmed buffered speech is sealed under the prior destination; idle clicks create no empty recordings. Continuous speech crosses the boundary without duplicate pre-roll. The router preserves each segment's destination through delayed recognition/finalization. The existing bounded-backlog recovery policy still applies.

`dictation-controller.js` forwards segment metadata to `dictation-manuscript.js`. Its text session validates immutable project/scene/package identity and expected canonical text, deduplicates finals per segment/utterance, inserts through native editor commands, and rebases live offsets after each insertion. Equal-offset destinations use anchor creation order. Programmatic selection changes are not user relocations; selected replacement and manual typing during capture remain unavailable.

The manuscript projection clones the existing author-mark layer only when canonical text, anchor positions or author marks change. Partial revisions update their own dotted spans; a single visible caret identifies the active destination even while earlier speech finalizes elsewhere. Native caret hit testing maps visible projected text back to canonical offsets. The replacement layer explicitly paints plain text, inherits body padding/typography, follows native author-mark refreshes and extends only its render-time scroll bounds. Partials and anchor IDs never enter persistence or undo history. Final text uses the existing chronology/autosave/project services. Protected recordings and their storage contracts remain unchanged; no automatic deletion is introduced.

The operational boundary and verification cases are in [WP-04's execution contract](../implementation/active/narration-vtt-phase-03.md#wp-04-execution-and-insertion-anchor-transition-contract-3-december-2026). Physical microphone acceptance remains an author gate; a word crossing a logical cut can still be recognized imperfectly even though its audio is retained.
