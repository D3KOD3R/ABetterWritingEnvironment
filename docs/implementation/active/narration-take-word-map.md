# Narration take word map: timing register for saved takes

**Status:** Proposal for discussion. No code changes. This is the recommended foundation for the Opened Take repair (OT-1 to OT-11 in `narration-card-metrics.md`) and for the narration card metrics (ND-08/ND-09).
**Branch:** `feature/narration-card-metrics` (base `caac813`).
**Updated:** 15 December 2026
**Inputs:** source audit of this branch; the Codex research handoff `ABE_Narration_Suite_Research_and_Engineering_Handoff_REVISED.md` (15 December 2026, reviewed at `caac813`); shallow source reads of five external projects (pinned below).

## Execution contract

- **Goal:** every saved take has one stored map that links each manuscript word in the take to where it was spoken in the audio, how sure we are, and what was actually heard. Selection, highlighting, re-record ranges, take metrics and (later) proofing all read that map instead of guessing.
- **Read first:** this file; `agents/AudioVoiceAgent.md`; `agents/PersistenceAgent.md` before storing the map; `narration-card-metrics.md` (OT findings, ND decisions).
- **Non-goals (this contract):** punch-and-roll splicing, proofing UI, marker export, lossless capture (NF-T16), new speech models or runtimes, forced-alignment models. They are listed as consumers only.
- **Verification:** focused unit tests on fixtures with known word times; replay of real takes; supervisor `npm run repo -- test --changed`; an author RUN using the Opened Take on a take longer than 5 minutes.

## Answer in brief

**Recommendation: a hybrid.** Use word or token timestamps from the speech engines ABE already ships (Sherpa during and after the take; Whisper as the quality and proofing pass). Write our own lightweight code for everything around them: mapping heard words onto manuscript words, filling gaps, snapping to silences, and storing the result once per take.

- **Don't build our own timing from audio alone.** An energy or voice-activity analysis can find pauses reliably. It cannot tell where word 37 falls inside a continuous phrase. ABE already has that (`browser-audio-energy-v3`); it is the fallback that produces today's drift.
- **Don't route takes through the VTT Moonshine engine for timing.** The Moonshine sidecar reports utterance-level timing only, and its own comment says word timing is unvalidated (`services/audio/sidecars/moonshine_dictation.py:42`). Its model lease and dictation policies (silence close, rollover, RAM-only) are built for dictation. Reuse VTT's capture and transport infrastructure (NF-T14), not its model, for this.
- **Sherpa already produces what we need and we throw it away.** The installed `sherpa_onnx` 1.13.0 returns `tokens`, `timestamps`, `start_time` and per-token probabilities on every result. `sherpa_onnx_streaming_sidecar.py` only reads `.text`. The sidecar is already running during takes as the local clean-up tracker, so live word timing costs almost nothing extra.
- **Kosmos (MIT) has shipped this exact design**, with two timing tiers. During recording, Follow places confirmed manuscript words on the recording clock (`manuscript-clock`). "Check chapter" then replaces that with Whisper word timestamps diffed against the manuscript (optional WhisperX refinement). Redo ranges are built from manuscript tokens, and Kosmos refuses to create one without timed audio.

## Why re-record selection still picks the wrong words (OT-2)

The earlier fix added Whisper word timestamps (`whisper-cpp-word-timestamps-v1`). It improved the wrong layer, and three faults stop it working:

1. **No manuscript link.** The timestamps are attached to *transcript* words. The Opened Take still converts audio time to manuscript text by straight proportion (`narration-recording-review-service.js`, `resolveReviewOffsetsFromTimeRange` / `resolveReviewTimeRangeFromOffsets`). Even perfect timestamps can't fix a proportional mapping.
2. **Long takes never get timestamps, and crash the host.** The browser sends the whole take as base64 16-bit WAV at the decode rate (`encodeAudioBufferToPcm16WavBytes`, `createWhisperCppWordTimingProvider`). At 48 kHz the 25 MB body limit is reached at about 3¼ minutes of audio. The 5:52 take in the author's screenshot (`durationMs` 352651) needs about 34 MB of WAV, roughly 45 MB once base64-encoded. In RUN `20261215T061713Z-nf-baseline-316e8202` the alignment job loaded that take at 06:25:22–23 and the host died at 06:25:28 with `Request body too large.` The host-crash defect and OT-3 share this cause. The temporary WAVs under `.tmp/realtime-speech/word-timings` are also never deleted.
3. **All-or-nothing use.** `resolveNarrationRecordingAlignedWordTimings` throws the whole map away if one token, the word count or the hash disagrees. The whole take then falls back to evenly spaced estimates.

## What ABE already has

| Piece | Where | State |
| --- | --- | --- |
| Whisper word timestamps (`-oj -ojf -sow`, small.en) | `realtime-speech-bridge.ts` `runWhisperCppWordTimingTranscription`; editor `createWhisperCppWordTimingProvider` | Works for short takes; transport fault above; timestamps are transcript-relative |
| Whisper clean-up transcript (sliding 30 s windows) | `realtime-speech-bridge.ts` `runWhisperCppChunkedTranscription` | A **second** Whisper pass over the same audio |
| Sherpa streaming recognizer with token timestamps | `sherpa_onnx_streaming_sidecar.py` | Timestamps available from `get_result_all`, currently discarded |
| Energy speech segments, silence-snapped seeking | `narration-recording-alignment-service.js` (`browser-audio-energy-v3`, `resolveNarrationRecordingAlignedSeekTime`) | Useful for pauses and cut points; not word timing |
| Manuscript-constrained live matcher | `narration-follow-alignment-service.js` | Live, windowed; not built for whole-take offline matching |
| Waveform peaks | `app.js` `loadNarrationRecordingWaveform` | Decodes the take separately from alignment (`app.js:12434` and `:12499`) |
| VTT capture (AudioWorklet, 20 ms 16 kHz frames, sequencing, leases) | `dictation-capture.js`, `dictation-pcm-worklet.js`, `services/audio/src/dictation-engine.ts` | Candidate shared capture (NF-T14); not needed for this proposal |

## Options compared

| Option | What it is | Timing quality | Extra runtime cost | New dependencies | Complexity | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| A. VTT Moonshine in the background | Run each take through the dictation model for timing | Utterance-level today; word timing unvalidated | A second model resident beside Sherpa/Whisper | None, but upstream word-timing validation needed | Medium–high: lease conflicts with dictation, policy separation | Reject for timing; reuse VTT capture and transport only |
| B. Our own annotation, no acoustic model | Energy/VAD segments, words spread across them | Good pause edges; poor word positions inside phrases | Very low | None | Low, but it is today's fallback and causes the drift | Keep only as the silence map and last-resort fallback |
| C. Existing engines plus our own mapping (**recommended**) | Sherpa/Whisper timestamps → deterministic manuscript diff → gap fill → silence snap → stored map | Word-level; Whisper "accurate to a few hundred ms" (Kosmos's own note); Sherpa frame-level, to be measured | Live: near zero (Sherpa already running). After take: one pass, low priority | None | Medium; about 4 small services | Adopt |
| D. Forced alignment (WhisperX / CTC wav2vec2) | Align known manuscript text to audio | Best boundaries | Large model and Python runtime | Yes (heavy) | High | Later upgrade behind the same map interface; not independent evidence for proofing |

## Recommended design

### One stored map per take, in two tiers

1. **Provisional (during the take, ready when it stops).** The Sherpa clean-up tracker reports token timestamps. The sidecar adds the stream's absolute sample offset across endpoint resets. The editor converts samples to take time using the measured offset between PCM capture start and `MediaRecorder` start. These words are diffed onto the armed passage at finalization. The take's metrics (ND-08) are written then. Gaps from coalesced or dropped frames are marked unknown, never guessed.
2. **Verified (once, after the take, low priority).** One background job runs on the saved take and replaces the provisional tier. It decodes the take once, deriving waveform peaks, the silence map and 16 kHz mono PCM, then sends chunked 16 kHz PCM (no 25 MB bodies). Whisper produces the transcript and word timestamps in **one** run, replacing the separate clean-up pass. Sherpa is the fast fallback when Whisper is unavailable. The result is stored and not recomputed on load. It is redone only on explicit "Re-check take", a schema version change, or the take's passage changing.

### Map contents (draft)

Per take: `schemaVersion`, `tier` (`provisional` | `verified`), `engine` and model, `mediaFingerprint`, `manuscriptSpanFingerprint` (scene revision plus span text hash), `durationSeconds`, `silences[]`, and summary metrics (words in span, words heard, active speaking seconds, average wpm).

Per manuscript token in the span (plus a small context margin):
- `startOffset`, `endOffset`, `written`, `heard`
- `state`: `matched` | `different` | `missing` | `interpolated`
- `startSeconds`, `endSeconds`, `confidence`, `source`

Unmatched heard words are kept as `insertions[]` with times. Those are later proofing evidence; they are never used to change the manuscript.

### Building the manuscript projection (our own code)

- **One shared narration tokenizer and normalizer.** It covers numbers, hyphenated compounds, apostrophes and curly quotes, and replaces four current tokenizers (see Consolidation).
- **A deterministic diff** (Myers/LCS over normalized spoken units) between manuscript tokens and heard words. Kosmos `proof/align.ts` (`alignManuscriptTokens`, `diffTokens`; MIT) is the reference. We'd write our own, or port it with attribution after a licence check at a pinned SHA.
- **Disagreement handling as Kosmos does it.** One word heard as several, or several as one, is a substitution. A longer mismatch on both sides gets no invented pairing.
- **Gap fill.** Missing tokens between two timed neighbours are interpolated inside that window and snapped to silence edges. They're marked `interpolated` and are never presented as measured.
- **Silence map** from the audio, with an adaptive threshold (a quiet-frame percentile plus a margin). This follows Kosmos `proof/silence.ts`: recogniser timings smear silences, so pause edges must come from the audio.

## External project audit (shallow source read, 15 December 2026)

Nothing was built or run. Each licence below is as stated in the repository's licence file; a full dependency/notice audit is required before any port.

| Project | Pinned SHA | Licence | Relevant source | Finding | Verdict |
| --- | --- | --- | --- | --- | --- |
| [Kosmos](https://github.com/Parafield-Official/kosmos) ("free desktop studio for human-made audiobooks") | `8ba3a2b` | MIT | `src/core/proof/align.ts`, `proof/selection.ts`, `proof/silence.ts`, `proof/pipeline.ts`, `audio/splice.ts`, `teleprompter/session-tape.ts`, `electron/asr.cjs`, `electron/alignment.cjs` | Two timing pipelines (`manuscript-clock` live, `forced-alignment` for takes). Whisper.cpp small.en with `-ojf -sow`, after ffmpeg conversion to 16 kHz mono. Per-token `matched/different/missing`. Redo scopes (selection/sentence/paragraph) with `ready/partial/unavailable` timing. Non-destructive splice with crossfade. Widens word pickups to whole lines because word times are approximate. | Port ideas and possibly the diff/normalizer with attribution; closest overall reference |
| [McFadden Editing Suite](https://github.com/mcfaddenaudiobooks-del/McFadden_Editing_Suite) | `473d6de` | MIT | `Proof_Listener.py`, `trap_words.csv` | faster-whisper `word_timestamps=True`, with `initial_prompt` biasing toward script vocabulary. Windowed fuzzy matching (difflib) with heuristics. Exports Audacity labels and REAPER region CSV. | Independently implement the ideas (vocabulary prompt, trap words, marker formats); code is a single Tk script, not portable |
| [VoiceCue](https://github.com/zms618/VoiceCue) | `907c086` | **No licence file (all rights reserved)** | `src/core/matching/`, `docs/architecture-audit-2026-09.md` | Sherpa streaming plus faster-whisper. Notes that `MediaRecorder` timeslice WebM chunks are not independently decodable. | Ideas only; do not copy code |
| [Open Prompter](https://github.com/lelanddutcher/open-prompter) | `9be1a09` | MIT | `PrompterViewModel.swift` | Apple `SFSpeechRecognizer`, follow-only | Follow UX reference only; not relevant to take timing |
| [Voice-Activated Teleprompter](https://github.com/jlecomte/voice-activated-teleprompter) | `cd222c8` | MIT | `src/` (Web Speech) | Web Speech plus Levenshtein matching, follow-only | Not relevant to take timing |

"Audiobook Production Studio" was taken to be Kosmos's description of itself. If it is a separate repository, it still needs reviewing.

## Surface areas, overlap and consolidation

### Consumers of the map

| Consumer | Today | With the map |
| --- | --- | --- |
| Opened Take (OT-1 to OT-11) | Transcript words, proportional time↔text | Manuscript text with heard differences marked; selection by manuscript token; cursor and highlight from the map; partial DOM updates |
| Re-record selection | Linear guess of the manuscript range | Exact token range; selection, sentence and paragraph scopes; refuses when timing is unavailable (as Kosmos does) |
| Narration card metrics (ND-08/ND-09) | Not built | Words narrated, newly covered words, active speaking time and wpm, written once per take from the map |
| Proofing and pickups (benched G; handoff §9) | Not built | `different`/`missing`/`insertions` are the pickup candidates; the verified tier is independent recognition evidence, not forced alignment |
| Punch-and-roll (handoff §8) | Not built | Cut points come from word ends snapped to silences; pre-roll start from the map |
| Marker export (handoff §9) | Not built | Audacity labels / REAPER CSV straight from the map |
| Follow replay fixtures (NF-T10) | Scratch scripts | Verified maps of real takes become timed replay fixtures |
| Pronunciation and character continuity (handoff §10) | Not built | `heard` per occurrence across takes |

### Consolidation opportunities (verified in source)

1. **Whisper runs twice per take**: the clean-up transcript (`runWhisperCppChunkedTranscription`) and word timings (`runWhisperCppWordTimingTranscription`). One `-ojf` run gives both.
2. **Each take is decoded twice**: once for the waveform (`app.js:12434`) and once for alignment (`app.js:12499`). Decode once and derive peaks, silences and 16 kHz PCM together.
3. **Four tokenizers**: the Follow aligner, review `tokenizeReviewWords` (`/\S+/`), alignment `splitTranscriptWords`, and reading-rate `countNarrationWords`. Replace them with one narration tokenizer.
4. **Three block-range builders**: `resolveNarrationFollowBlockSource` (repaired), review `createSceneBlockRanges`, and voice-recording `createVoiceRecordingSceneBlockRanges`. Use the repaired one everywhere, which also closes OT-8.
5. **Two matchers**: the Follow live matcher, and the alignment service's transcript-to-recognized matcher. The map uses one offline diff; Follow keeps its live windowed matcher and shares the normalizer.
6. **Transport**: chunked 16 kHz PCM upload (as the realtime session already does) replaces base64 whole-file bodies, which also fixes the host crash.

## Cross-check of the Codex handoff

**Confirmed in source:**
- `createScriptProcessor(4096, 1, 1)` in `narration-live-audio-frame-service.js:259`, and the 5000 ms chunk defaults. The effective chunk is **700 ms** (`app.js:1646` overrides the default).
- `packages/audiobook-schema` defaults to 48 kHz `pcm-s24le` WAV while the recorder produces `audio/webm`.
- The VTT AudioWorklet capture exists.
- The host crash is real. It is caused by the word-timing request (above), not only by "oversized requests" in general.

**Corrections and additions:**
- **"156/156 preceded final anchor-guard tests":** the supervisor was re-run on the final, unchanged source before the commit: FULL 156/156, report `20261215T090845-2ca7`. The spec line in `narration-follow-repair.md` still says "Re-run before commit". That line is stale and should be updated.
- **"Reuse `SectionTakeState`, `RecordingClip`, `TimelineItem`":** these types are imported only by `test/audiobook-schema.test.mjs`. The runtime stores takes in `workspace.voiceRecordings` with a different shape. Reusing the schema means first deciding whether to migrate take records onto it or retire it. It is not a drop-in.
- **Proofing independence:** agreed with the handoff. The verified tier uses independent recognition (Whisper), not forced alignment, so `different`/`missing` are evidence rather than artefacts of the aligner.

## Plan (tickets, in order)

| ID | Ticket | Gate / test |
| --- | --- | --- |
| TWM-T01 | Fix word-timing transport: decode once, send chunked 16 kHz mono PCM, clean temporary WAVs; host returns a controlled error instead of exiting (shared with the host-crash session) | A 20-minute take gets timings; an oversized request returns an error and the host stays up |
| TWM-T02 | Shared narration tokenizer/normalizer and one block-range builder | Unit tests: numbers, hyphens, quotes, apostrophes, stale blocks |
| TWM-T03 | Manuscript projection: deterministic diff, disagreement rules, gap fill, silence snap; silence map with adaptive threshold | Fixtures with hand-labelled word times; measured median/p95 boundary error reported |
| TWM-T04 | Take word map record: schema, fingerprints, tiers, storage location (PersistenceAgent), once-per-take write, invalidation rules | Save/reopen/Save As/relocation tests; no recompute on load |
| TWM-T05 | Sherpa sidecar token timestamps with absolute sample offsets; provisional tier written at finalization; capture/recorder clock offset measured | Live take produces a provisional map; gaps marked unknown |
| TWM-T06 | Verified-tier job: one Whisper `-ojf` run (transcript plus timings) replaces the separate clean-up pass; Sherpa fast fallback; low priority, cancellable, paused while recording | One Whisper process per take; capture unaffected during jobs |
| TWM-T07 | Opened Take rebuilt on the map (OT-1 to OT-11): manuscript display, token selection, live drag feedback, stable zoom window, partial DOM updates | Author RUN: drag-select highlights the right words on a 5+ minute take |
| TWM-T08 | Re-record ranges from the map with selection/sentence/paragraph scopes; refuse or warn when timing is unavailable or partial | Re-record replaces exactly the selected manuscript words |
| TWM-T09 | Take metrics from the map feed narration cards (ND-08/ND-09) | Metrics written once per take; history unaffected by retakes |
| Later | Proofing/pickups, marker export, punch-and-roll splice, forced-alignment upgrade, vocabulary biasing | Separate approval |

## Open decisions (to work through one at a time)

1. **Verified-tier engine:** Whisper (better text, independent evidence for later proofing, slower) with Sherpa as fallback (recommended), Sherpa only, or Whisper only?
2. **Provisional tier during the take:** build it from Sherpa token timestamps (recommended), or wait for the verified pass?
3. **When the verified pass runs:** automatically after each take at low priority, paused while recording (recommended), or only when a take is opened?
4. **Opened Take text:** manuscript text with heard differences marked (recommended, as Kosmos does), or the raw transcript?
5. **Where the map is stored:** a per-take asset file next to the audio (recommended; a 20-minute take is a few hundred KB of JSON), or inline on the take record in the project file?
6. **Existing takes:** compute the map once when first opened (recommended), or batch-process every take?
7. **Default re-record scope:** exact selection, or snap to sentence (Kosmos offers both)?
