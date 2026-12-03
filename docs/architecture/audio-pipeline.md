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

## Guided speech setup and input validation

The editor's shared `pinnable-accordion.js` owns stable section IDs, one unpinned open section, pinned expansion and an explicit wizard-target transition. Renderers consume its snapshot; repeated telemetry/settings renders do not repeat target transitions. Only pin IDs persist through desktop speech settings. Expansion is session state. Narration uses six sections without refactoring other panels. Status, input cancellation and recovery actions remain outside collapsible content. The STT microphone transport is physically a child of `.dictation-tabs`; ordinary Manuscript keeps the existing header mount. Both dispatch to the same controller/owner.

Onboarding evidence and operational readiness are separate. Desktop settings retain version-1 microphone validation keyed to selected device/channel (and the enumerated device group when available), an explicit deferred-refinement preference, live model assignment and completion. Historical step/completion flags alone cannot validate a microphone or refinement choice. Changing input invalidates microphone evidence/completion but retains independent model/refinement/pin choices; a changed OS-default device group is detected on discovery. A ready verified model is still required, and current permissions, device availability, runtime/encoder, saved package, scene and recovery state independently govern recording readiness.

Input Test reuses `startDictationCapture`, the host `input-test` lease and bundled `createLocalVad`; it never starts the recognition engine, manuscript session or recording router. `microphone-validation.js` analyzes 320-sample/20 ms PCM16 frames, retaining only a partial frame and a 100-frame boolean window. Acceptance needs 60 VAD-positive frames with RMS >= 0.01 (-40 dBFS) within the rolling two seconds. Any peak >= 0.98 restarts accumulation. These intentionally conservative onboarding thresholds differ from live dictation's 160 ms activation debounce. Visual feedback distinguishes low/no speech, usable speech and clipping; success automatically stops tracks/worklet/context, disposes VAD, releases the host lease, then persists validation and advances. Cancellation or failed/late startup cannot write successful evidence. No additional model, audio file, transcript or project schema is introduced.

Measured with the existing 16 kHz speech fixture and real bundled libfvad: accepted at sample 41,280 (2.58 s); maximum observed pre-acceptance RMS 0.06449 and peak 0.21448. The -20 dB version peaked at RMS 0.007806 and did not pass; -40 dB, silence, an 80x saturated version and isolated decaying random impulses also did not pass. These are bounded fixture measurements, not general noise rejection or physical-device calibration. Group identifiers may change with browser origin/profile, requiring revalidation. Broader room noise, gain usability and physical microphone acceptance remain author gates.
