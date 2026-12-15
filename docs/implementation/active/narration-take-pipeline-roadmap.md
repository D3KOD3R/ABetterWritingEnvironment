# Narration take pipeline: roadmap and handover tasks

**Status:** Approved roadmap, ready for implementation. No code changed yet.
**Branch:** `feature/narration-take-pipeline`, based on `feature/narration-card-metrics` @ `081fe87` (which contains the Narration Follow repair `caac813`).
**Updated:** 15 December 2026
**Author approvals (15 December 2026):** phases 1–4 below, including the lossless master sink (this is the NF-T16 approval for the scope stated here). The author will not record production audio before the Opened Take fixes land, so phase 2 comes before phase 3.

## Execution contract (read before any task)

- **Goal:** take audio is saved safely at any length, every saved take has a stored word map linking manuscript words to audio time, the Opened Take and Re-record selection work from that map, and new takes are recorded losslessly on one shared sample clock.
- **Read first:** `AGENTS.md`, then this file. Load `agents/AudioVoiceAgent.md` for every task. Add `agents/PersistenceAgent.md` (with `docs/architecture/project-storage-contract.md`) for tasks marked **P**, `agents/DesktopAgent.md` for tasks marked **D**, and `agents/FeatureWorkAgent.md` for author-facing changes marked **F**. Do not pre-load other agent files.
- **Background, only when a task needs it:** `narration-take-word-map.md` (rationale, options, external audit), `narration-card-metrics.md` (Opened Take findings OT-1–OT-11, narration-card decisions ND-01–ND-11), `narration-follow-repair.md` (NF tickets; NF-T14/NF-T16 map to phase 3).
- **Rules:**
  - Work one task at a time, in order, with one commit per task.
  - Preserve unrelated work and add no new dependencies.
  - Keep existing WebM takes playable throughout.
  - Never let a background job alter or trim master audio.
  - Update `features.md` Feature 04 for author-facing changes.
- **Per-task verification:** focused tests for the task, then `npm run repo -- test --changed --level affected --base 081fe87`. Record results in the task's row of the Progress log below.
- **Phase gates:** author acceptance through the RUN controller (`tools/regression-workspace/regression-run-controller.mjs`, process in `regression-workspace-logging.md`), using a disposable project created in the UI, never the author's manuscript. Stop at each gate and report; do not start the next phase until the author accepts.
- **Stop and ask** if a task needs a schema change not described here, a new dependency, a change to Dictation/VTT behaviour, or deletion of any existing user audio.
- **Out of scope:** narration card UI, punch-and-roll, proofing/pickup UI, marker export, forced-alignment models, new speech models, migrating Dictation onto the shared capture owner, retention or quota automation.

## Adopted defaults

These are adopted for this handover. The author may override any of them before the task that uses it starts.

| ID | Default | Used by |
| --- | --- | --- |
| TP-D01 | Take media moves over chunked binary requests (≤ 2 MB each, sequence-numbered). Whole-file base64 media saves and loads are retired. | 1.2, 1.3 |
| TP-D02 | Narration capture turns off browser echo cancellation, noise suppression and automatic gain. Applied settings are recorded on the take. | 1.4 |
| TP-D03 | Word map times are stored as sample positions plus sample rate, never as wall-clock times. | 2.3 onward |
| TP-D04 | The map is stored as a per-take asset file beside the audio (`assets/audio/<take>.words.json`), not inline in the project file. | 2.3 |
| TP-D05 | Existing takes get a map computed once, the first time they are opened. | 2.3, 2.4 |
| TP-D06 | The verified timing engine is Whisper (one run gives transcript and word times), with Sherpa as the fallback. It runs automatically after each take at low priority and pauses while recording. | 2.4 |
| TP-D07 | The Opened Take shows manuscript text, with heard differences marked; not the raw transcript. | 2.5 |
| TP-D08 | Re-record default is the exact selection snapped to whole words; sentence and paragraph scopes are offered. Ranges with no timing are refused, and partial timing shows a warning. | 2.6 |
| TP-D09 | New masters are mono PCM WAV, 24-bit, at the device's negotiated rate, with no resampling of the master. Existing WebM takes stay as they are. | 3.2 |
| TP-D10 | The provisional (live) word timing comes from Sherpa token timestamps on the shared sample clock and is replaced by the verified tier. | 4.1, 4.2 |

## Roadmap

| Phase | Outcome | Gate |
| --- | --- | --- |
| 1. Durable media transport | Takes of any length save, load and play; one bad request can't stop the host; capture is unprocessed | Author RUN: 30-minute take; browser killed mid-take |
| 2. Take word map core | Opened Take selection, highlight and Re-record ranges are correct on long takes | Author RUN: drag-select and re-record on a 5+ minute take |
| 3. Shared capture and lossless master | New takes are lossless WAV; Follow and recording share one capture and one sample clock | Author RUN: 30-minute lossless take; playback; Follow unaffected |
| 4. Live provisional timing | A take has a usable word map the moment it stops; take metrics are written once | Author RUN: open a take immediately after Stop |

## Tasks

### Phase 1: durable media transport

**1.1 Host request-body safety (D).**
- **Problem:** `apps/desktop/server.mjs:27` awaits `readRequestBody` (lines 173–187, 25 MB limit) with no `try`. An oversized body becomes an unhandled rejection that exits the host.
- **Do:** catch it, answer HTTP 413 with a JSON message, and keep serving. Allow per-route limits (small for JSON APIs; binary chunk routes from 1.2 are bounded per chunk).
- **Accept:** a test sends a 30 MB body, gets 413, and a following request succeeds.

**1.2 Stream take media to disk while recording (P, D).**
- **Problem:** the recorder collects 1-second chunks in memory (`narration-recording-command-service.js:260`, `narration-take-service.js` `createNarrationRecordingBlob`) and saves once at Stop as base64 (`narration-media-service.js:38`, `narration-recording-finalization-service.js:82–89`, host `/api/project-media/save` at `http-app.ts:745`).
- **Do:**
  - Append each chunk during recording to a staging file through a new chunk route: sequence numbers, acknowledgement, containment checks, and no `activeProjectRoot` taken from the client beyond what existing routes allow.
  - On Stop, verify the sequence and byte count, then move the file into `assets/audio/` atomically.
  - If the browser or host dies mid-take, keep the staging file and report it on the next open. Recovery UI is out of scope; never delete it automatically.
  - Define the behaviour of Save As, relocation and take deletion with the storage contract.
- **Accept:**
  - A 30-minute take saves.
  - No media request exceeds 2 MB.
  - Killing the browser mid-take leaves the recorded audio on disk.
  - Existing takes still load.

**1.3 Stream media for load, playback and decode (D).**
- **Problem:** `/api/project-media/load` (`http-app.ts:786`) returns whole files as base64.
- **Do:** add a GET route with HTTP Range support (containment-checked), and use it for playback (`app.js` `playVoiceRecordingPreview`), waveform loading (`loadNarrationRecordingWaveform`) and the alignment job.
- **Accept:** a 30-minute take plays and seeks; memory stays bounded; old takes play.

**1.4 Unprocessed narration capture (F).**
- **Problem:** `narration-recording-command-service.js:170` requests `getUserMedia({ audio: true })`, so Chrome applies echo cancellation, noise suppression and automatic gain.
- **Do:** request all three off (TP-D02). Store `track.getSettings()` on the take record, then confirm Follow still tracks with Web Speech and with the Sherpa fallback.
- **Accept:** applied settings are visible in the take record; Follow smoke still passes.

### Phase 2: take word map core

**2.1 One narration tokenizer and one block-range builder.**
- **Do:** replace the separate tokenizers with one module:
  - the Follow aligner;
  - review `tokenizeReviewWords` and `splitTranscriptWords`;
  - alignment `splitTranscriptWords`;
  - the Follow transcript window `splitTranscriptWords`;
  - reading-rate `countNarrationWords`.

  The desktop `realtime-speech-bridge.ts` copy may stay host-side, but it must give the same results (shared fixtures).
- The module handles numbers, hyphens, curly quotes and apostrophes.
- Use the repaired `resolveNarrationFollowBlockSource` in place of the review service's `createSceneBlockRanges` and the voice-recording service's `createVoiceRecordingSceneBlockRanges` (closes OT-8).
- **Accept:** unit tests cover each case, including stale blocks; the Follow tests are unchanged.

**2.2 Manuscript projection and silence map (pure modules).**
- **Do:**
  - A deterministic diff (Myers/LCS over normalized spoken units) between the take's manuscript tokens and heard words with times.
  - Disagreement rules: one-to-many and many-to-one are substitutions; longer mismatches get no invented pairing.
  - Gap fill between timed neighbours, marked `interpolated`.
  - Snapping to silence edges.
  - A silence map with an adaptive threshold (a quiet-frame percentile plus a margin).
- **Reference:** Kosmos `src/core/proof/align.ts`, `proof/silence.ts` (MIT, pinned `8ba3a2b`). Ideas, or a port with attribution after checking the licence file. Do not copy from VoiceCue, which has no licence.
- **Accept:** fixtures with hand-labelled word times (omission, insertion, substitution, repeat, numbers); report the median and p95 boundary error in the progress log.

**2.3 Word map record and storage (P).**
- **Do:**
  - Versioned schema: tier (`provisional`/`verified`), engine/model, media fingerprint, manuscript span fingerprint, sample rate and sample positions (TP-D03), silences, insertions, summary metrics.
  - Per manuscript token: offsets, `written`, `heard`, `state` (`matched`/`different`/`missing`/`interpolated`), start and end samples, confidence, source.
  - Store as a per-take asset file (TP-D04). Write once, and never recompute on load.
  - Recompute only on explicit re-check, a schema version change, or a span fingerprint mismatch.
  - Existing takes are computed once on first open (TP-D05).
- **Accept:** Save, reopen, Save As, relocation and take deletion keep the map consistent; loading a project does no timing work.

**2.4 Verified timing pass (D).**
- **Do:**
  - Decode each take once, producing peaks, silences and 16 kHz mono PCM together. This removes the duplicate decode at `app.js:12434` and `:12499`.
  - Send 16 kHz PCM in chunks; this replaces `encodeAudioBufferToWavBase64` whole-file bodies.
  - Run Whisper **once** with `-oj -ojf -sow` to get the transcript and word times. This replaces the separate clean-up pass (`runWhisperCppChunkedTranscription`) and `runWhisperCppWordTimingTranscription` in `realtime-speech-bridge.ts`.
  - Fall back to Sherpa when Whisper is unavailable.
  - Delete temporary WAVs under `.tmp/realtime-speech/word-timings`.
  - Run as a low-priority, cancellable job that pauses while recording (TP-D06), and write the verified tier.
- **Accept:** a 30-minute take gets a verified map; Whisper runs once per take; recording during a job loses no audio.

**2.5 Opened Take rebuilt on the map (F).**
- **Do:** fix OT-1 to OT-11 (see `narration-card-metrics.md`).
  - Show manuscript text with heard differences marked (TP-D07).
  - Select by manuscript token from word clicks and waveform drags, with live feedback during the drag (add pointer-move).
  - Keep the zoom window stable while selecting.
  - Drive cursor and highlight from the map.
  - During playback update only classes and positions, with no `outerHTML`/`innerHTML` rebuilds (`app.js` `syncNarrationRecordingReviewDom`).
  - Plain click clears the selection.
  - Remove dead code (`renderMatchedManuscriptFallbackHTML`, `createManuscriptWordRecordsForLine`).
  - Add keyboard selection.
- **Accept:** on a 5+ minute take, a waveform drag highlights exactly the words spoken in that span; it still works while playback is running.

**2.6 Re-record ranges from the map (F).**
- **Do:** build the re-record manuscript range from map tokens (TP-D08). Retire `resolveReviewOffsetsFromTimeRange` and `resolveReviewTimeRangeFromOffsets` from the selection path.
- **Accept:** re-recording replaces exactly the selected manuscript words; untimed ranges are refused with a message.

**Gate 2.** Author RUN, then stop.

### Phase 3: shared capture and lossless master

**3.1 Shared narration capture owner.**
- **Do:**
  - Build one AudioWorklet-based owner (follow the `dictation-capture.js` / `dictation-pcm-worklet.js` pattern) with one sample counter.
  - It feeds the master sink at the device rate, plus a 16 kHz stream for Follow and Sherpa. That stream replaces the `createScriptProcessor(4096, 1, 1)` path in `narration-live-audio-frame-service.js:259`; the effective chunk size is 700 ms (`app.js:1646`).
  - Leave Dictation unchanged.
- **Accept:** Follow behaves as before (repeat the Follow smoke); one microphone owner; resources released on Stop and on pane exit.

**3.2 Lossless master sink (P).**
- **Do:** write mono PCM WAV, 24-bit at the negotiated rate (TP-D09), through the 1.2 chunk transport. Finalize the header on Stop. Record the negotiated format on the take.
  - Keep MediaRecorder WebM only as a fallback when the worklet is unavailable, and say so on the take.
  - Storage is about 520 MB per recorded hour; show the take size.
  - Do not add retention or quota rules.
- **Accept:** a 30-minute take is a valid WAV of the expected length; the sample count matches the duration; there are no gaps in the sequence.

**3.3 WAV masters through the existing paths.**
- **Do:** playback, waveform and the verified timing pass read WAV masters directly. The host reads the file and downsamples it, so no browser decode and upload is needed.
- **Accept:** a lossless take gets a verified map without any media upload.

**Gate 3.** Author RUN, then stop.

### Phase 4: live provisional timing

**4.1 Sherpa token timestamps.**
- **Do:** in `services/audio/sidecars/sherpa_onnx_streaming_sidecar.py`, read `get_result_all` (`tokens`, `timestamps`, `start_time`, `ys_probs`; available in the installed 1.13.0). Convert to absolute sample positions across endpoint resets, and return them with each snapshot. Keep the existing response fields.
- **Accept:** a contract test with a short WAV fixture gives increasing token times.

**4.2 Provisional map and take metrics at Stop.**
- **Do:**
  - Build the provisional tier from live tokens on the shared sample clock (TP-D10). Mark coalesced or dropped stretches as unknown, never guessed.
  - The verified pass replaces it later.
  - Write per-take metrics once from the map: words in span, words heard, active speaking time, average wpm, and the covered span. This is the hand-off point for narration cards ND-08/ND-09.
- **Accept:** a take opened right after Stop has working selection; metrics are written once and are not recomputed on load.

**Gate 4.** Author RUN, then stop.

## Progress log

| Task | Commit | Tests / supervisor report | Notes |
| --- | --- | --- | --- |
| 1.1 | | | |
| 1.2 | | | |
| 1.3 | | | |
| 1.4 | | | |
| 2.1 | | | |
| 2.2 | | | |
| 2.3 | | | |
| 2.4 | | | |
| 2.5 | | | |
| 2.6 | | | |
| 3.1 | | | |
| 3.2 | | | |
| 3.3 | | | |
| 4.1 | | | |
| 4.2 | | | |
