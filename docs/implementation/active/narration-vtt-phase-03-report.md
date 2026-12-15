# ABE VTT Phase 03 — implementation and verification report

Report closeout: 29 November 2026 (Australia/Perth); controlled verification completed 28 November. Branch: `feature/narration-vtt`. Accepted baseline: `947b535d639c729f57caefd828e9522d43549727` (Phase 02 implementation `4f4931e4e401df76ca9c5becf5558ac9dbc4e3f2`). Final implementation: `98258692927611d9d092b1417d5f1e9540fc574f`; subsequent closeout commits only update documentation. RUN identifiers below retain their UTC dates.

This is a developer implementation checkpoint, not blanket production or physical-microphone acceptance. The requirements register remains authoritative for deferred work.

## Delivered architecture and author workflow

Explicit Record binds the ordinary manuscript caret, project, scene and a physical capture epoch. One AudioWorklet input provides 20 ms mono 16 kHz PCM frames. ABE runs its own independent local VAD, maintains a fixed 8,000-sample / 16,000-byte pre-roll ring, starts logical segments on confirmed speech, and sends them through the existing local model adapter. Provider endpointing does not control the microphone or segment boundaries.

The shared machine setting is an integer 1–60 seconds, default 5. No speech for the selected interval closes a segment while the microphone remains blue Listening. New speech starts another segment at the same manuscript cursor. After 300 seconds without confirmed speech, ABE stops tracks, disconnects the graph, closes the worklet port and audio context, disposes VAD and clears the ring. Explicit rearm is required. Red means actual segment recording, not model startup, input testing or finalization.

Eight consecutive classifier frames (160 ms) confirm speech. A bounded confirmation grace handles speech starting at 4.9 seconds without closing the existing segment prematurely; the independent 300-second deadline has no grace. This replaced a tested 60 ms gate that admitted short synthetic fan/keyboard transients. There is no amplitude gate. RMS, peak and adaptive noise floor are telemetry, not a fabricated probability.

Continuous input rolls at 230 seconds before the unchanged 240-second backend limit. Segment-local sample/source offsets and sequences begin at zero; ephemeral metadata retains global capture ranges. One backend/model lease processes segments in order. Pending PCM is bounded to 20 seconds (640,000 bytes), with three logical queue slots and one triggering frame retained. Overflow releases capture and requires recovery. The worklet independently bounds unacknowledged delivery to 128 frames. This is not unlimited unattended dictation.

Accepted PCM remains until acknowledged; exact duplicate transport retries return the prior result. Finalization, manuscript insertion, save and acknowledgement have separate retry stages. Native final deduplication includes session ID because provider utterance IDs restart across segments. Provisional text stays outside canonical data. A discovered pump-settlement race is fixed and regression-tested: a close arriving while the prior pump settles now wakes the final short batch without requiring another speech event.

Completed audio remains protected FLAC, decoded to verify exact PCM equality before existing project registration. Save/autosave/Save As/reopen retain the Phase 02 project contract. No durable project schema, disk recovery journal, automatic cleanup or manuscript receipt was added. RAM queues are not crash-resumable.

The normal transport controls redraw only when their displayed state changes. Periodic telemetry previously replaced the Stop button during sustained speech and prevented a normal click; a regression test now preserves its DOM identity across unchanged observations. The workbench refreshes its own telemetry independently. Original file markers also refresh after publication acknowledgement, without rerunning the FFT. A rollover is labeled as an exact boundary with no new onset, rather than inventing another VAD confirmation.

## Developer workbench and reuse

Open **Version: Test → VTT Engineering & Reliability Workbench**. It observes the originating editor without arming/stopping capture or changing settings. It lists registered project recordings against a bounded actual audio-directory inventory, opens the validated project recordings folder, and verifies selected bytes/SHA-256 and decoded sample count before playback.

Waveform and Hann STFT waterfall share the real playhead. Pause freezes playback; seek/range selection updates analysis. Generic DSP accepts actual sample-rate metadata (tests at 16 and 48 kHz), FFT 512/hop 256, one-sided amplitude normalized by Hann-window sum, −100 dBFS floor, actual Nyquist and bounded 30-second worker jobs. dBFS is relative digital amplitude, not acoustic SPL. Source-rate decoding, waveform/spectrum rendering and playback-coordinate mapping are reusable; VTT markers remain a separate overlay.

Live snapshots show actual observed tracks/context, last valid speech, timers, ring/queue bounds, transport time, text timing, resource acknowledgements, saved ranges and errors. Transition history is capped at 256 items; decisions are sampled every 200 ms, capped at 300. Eviction is visible. Reopened files without original traces are labeled retrospective; no VAD decisions or word timestamps are reconstructed. OS process CPU/RSS and actual system sleep are unavailable in the observer and labeled accordingly.

CASE evidence imports are bounded local JSON and display their own source/RUN/input mode. Tests run through the caller-owned repository RUN driver, not an arbitrary-command UI or a second recorder. No private audio, manuscript, idle PCM or source delta is automatically uploaded or committed.

## VAD dependency

The bundled 15,331-byte libfvad WebAssembly artifact is from `@ozymandiasthegreat/vad@2.0.7`, an independent WebRTC classifier. The npm archive was SRI-verified before extraction; no package scripts ran. ABE verifies SHA-256 `3fadafc9c5c1c3117d0178ae631484c6dabc72e0f8742b95c370cd39f46cf171` before loading. BSD-3-Clause license, authors and patent notice accompany it. Initial WASM allocation is 16 MiB, not the compressed file size; dispose releases the classifier and allocation reference, while GC/RSS reclamation belongs to the browser. No model download, installer or cloud inference is introduced. The packaging repository is archived; future updates require deliberate provenance/regression review. See `services/audio/browser/vendor/README.md`.

## Verification

The initial baseline passed 151/151 tests. The supervisor escalated the changed scope to FULL and passed **155/155** after the last production patch: report `20261127T215415-62ac`, HEAD `35ed95a` plus the five-file delta subsequently committed unchanged as `9825869`. The final closeout recheck also passed **155/155**, zero failures: `.tools/reports/20261129T072710-6335/report.json`, implementation HEAD `98258692927611d9d092b1417d5f1e9540fc574f` plus documentation-only changes. Only this verification receipt and documentation wording changed afterward; production code is identical. No controller completion flag is used as a substitute for CASE assertions.

| Controlled CASE / RUN | Executed source | Result and scope |
| --- | --- | --- |
| `vtt-phase03-segments` / `20261127T150149Z-vtt-phase03-segments-bb0303c5` | `64f20fd4e6fba575abfc45a00fa6bd905ebac911` | Passed 11 checkpoints: real local recognition, two segments around a 20-second source pause, shared settings, observation, real elapsed 299/300-second release, exact saved PCM, native undo/redo and reload. |
| `vtt-phase03-rollover` / `20261127T214603Z-vtt-phase03-rollover-2316abbd` | `35ed95a94d8721c40988c5bbfcd735476c60948f` | Passed: 244.4316875 seconds of accepted audio across two contiguous files; ordinary Stop, verified playback, native history/reload. Scoped process measurements were collected during this RUN. |
| `vtt-phase03-rollover` / `20261127T215831Z-vtt-phase03-rollover-1f3b5dc6` | `98258692927611d9d092b1417d5f1e9540fc574f` | Passed all eight checkpoints on the final production commit: 244.950875 seconds of accepted audio, exact decoded PCM, original boundary markers after acknowledgement, ordinary Stop, verified playback/seek, native history and reload. |
| `vtt-native-manuscript` / `20261127T215129Z-vtt-native-manuscript-e79f0287` and linked `vtt-cold-reopen` / `20261127T215221Z-vtt-cold-reopen-4d0edf14` | `35ed95a94d8721c40988c5bbfcd735476c60948f` | Passed 17 Phase 02 checkpoints, including explicit save failure/retry, native beginning/middle/end insertion, formatting, both viewports, navigation drain, Save As, cold reopen, external-file preview and no unintended capture. |

Each listed completed RUN reports `sourceIdentityUnchanged: true`. The final implementation differs from the 300-second source only in added clock diagnostics, stable normal controls and workbench marker correctness; the inactivity policy is unchanged. The last patch has FULL automated and fresh long-rollover coverage, not a second final-head 300-second hardware claim.

Evidence stays in the external verification workspace under `regression-evidence/ABetterNovelAuthoringEnvironment/narration-vtt/<CASE>/<RUN>/`. Read `run-manifest.json`, `runtime-logs/log-session.json` and `manual-test-results/phase03-acceptance.json` (or `vtt-acceptance.json` for the Phase 02 case). `workbench-case-summary.json` is an explicit caller-owned import for the workbench. All source deltas, desktop state, fixture audio and project data remain local.

Screenshots, under each RUN's `manual-test-results/`, were inspected: `phase03-ready-before.png`, `phase03-progressive-recording.png`, `phase03-off-after.png` and `vtt-workbench-recording.png`. The segment RUN supplies ready/active/after-reload views; after reload it returns to the existing Narration Follow subpanel. The 299/300-second physical-resource assertions are in JSON, not inferred from that screenshot. The final rollover RUN supplies the corrected original-marker workbench view. Screenshots show disposable fixture projects, not an author manuscript. Existing crowded top navigation at the test viewport is not a claim of full visual/accessibility acceptance.

Earlier failures are retained rather than relabeled: `20261127T101320Z-vtt-phase03-segments-04dd9fa2` exposed the final-short-batch pump race; `20261127T150835Z-vtt-phase03-rollover-d56d3542` exhausted a 260-second wall allowance before 240 seconds of audio had actually arrived; `20261127T213740Z-vtt-phase03-rollover-1b60b8b4` exposed the repeatedly replaced Stop control. Each led to a bounded correction and fresh RUN. The capture sample clock and wall clock are separately reported; raising the test allowance did not raise the production cap.

### Measurements and their limits

| Measurement | Observed result | Scope |
| --- | --- | --- |
| Initial text | Record click → first canonical text 4,320 ms; VAD confirmation → first visible 2,662 ms / first canonical final 2,766.1 ms | Segment RUN, includes model/fixture startup; not human mouth-to-text latency. |
| Five-second endpoint | 5,000.1 ms and 5,017.7 ms after last confirmed speech | Wall-clock scheduling observations, not a guaranteed tolerance. |
| Inactivity release | Off observed at 300,022.7 ms inactivity; capture API teardown acknowledged in 7.4 ms | Chrome fake-device tracks ended, context/port closed, graph disconnected; real device and OS sleep unverified. |
| Ring / queue | Fixed ring 16,000 bytes; segment RUN queue high-water 50,560 samples / 101,120 bytes; zero pending after completion | PCM allocation, not total process RAM. |
| Segment disk | Two FLAC files: 240,000 and 163,520 samples; 135,856 and 92,061 bytes, total 227,917 bytes | Exact decoded samples equal ordered submitted PCM; no additional idle files. |
| Rollover before marker fix | 3,910,907 accepted and processed samples / 244.4316875 s; wall 247.763 s; queue high-water 65,600 samples / 131,200 bytes | RUN `2316abbd`; first range `[15680,3695680)`, next `[3695680,3926587)`. No missing or duplicated submitted samples. |
| Rollover storage | 3,112,326 + 196,924 = 3,309,250 bytes | RUN `2316abbd`, exact FLAC decode comparison; recognition accuracy at a boundary is a separate question. |
| Idle observer open | 10.013626 s, renderer task time 0.275686 s, JS heap 58,453,176 → 44,727,876 bytes | Chrome DevTools renderer metrics; not total CPU/RSS or leak acceptance. |
| Idle observer closed | 10.015469 s, renderer task time 0.245713 s, JS heap 45,784,384 → 44,085,720 bytes | Sequential observations, not a full paired closed/open/playing benchmark. |
| Sustained process resources | 20.155833 s window; owned RUN descendant CPU delta 25.375 s, including Python 20.453125 s; Python working set 270,237,696 bytes, private 351,961,088 bytes | Windows process snapshots during RUN `2316abbd`, Intel i9-10900KF / 20 logical processors. About 1.26 aggregate CPU cores, not whole-machine percent. Working sets can share pages; do not sum them as unique RAM. |

The process snapshots are retained as that RUN's `manual-test-results/process-metrics.json`. No performance acceptance threshold was invented.

Final RUN `1f3b5dc6`: wall 248.246 s; accepted = processed **3,919,214 samples / 244.950875 s**. Files cover `[15360,3695360)` and `[3695360,3934574)` with no overlap/gap: 230 s and 14.950875 s, 3,112,367 and 204,019 bytes (**3,316,386 bytes total**). Queue peak was 69,440 samples / 138,880 bytes. Source AudioContext was 44.1 kHz; capture time 245.960272 s. Explicit Stop released tracks, context, graph and port; observed API teardown was 60.4 ms. The successor correctly has zero pre-roll and no newly observed onset/confirmation. Workbench markers update after publication, and every FLAC decoded exactly to its ordered submitted PCM.

The production VAD fixture measurements are in `vad-fixture-measurements.json`. Original (498 frames / 333 classifier-positive), −20 dB quiet (498 / 228) and 1.5× rapid speech (332 / 256) each create one segment and retain fixture sample zero. Original/quiet confirmation is sample 7,680; rapid confirmation is 5,760. Silence (500 / 0), synthetic fan (500 / 5) and synthetic keyboard (500 / 74) create no segments with the 160 ms gate. Positive-frame counts are not false-positive/negative rates: there is no human phoneme annotation or representative real-room noise corpus. Cough, door, clipped-onset and physical-device tests remain outstanding.

Automated coverage includes exact 4.9/5/300-second clocks; alternate silence; fixed ring bounds; 250-second sample rollover; duplicate delivery and invalid replay rejection; serialized successor segments during blocked finalization; queue overflow; failed save with prompt hardware release and retry; pending host ownership; shared settings defaults/validation/locks; final-only insertion and segment ID deduplication; 16/44.1/48 kHz capture conversion; spectral tone/impulse/silence normalization; existing project/Follow/editor harness.

The controlled driver uses Chrome's deterministic fake microphone, pinned local Moonshine and the private FLAC codec. Recognition is real; human speech/hardware is not. Source SHA, fixture/hash, assets/PCM hashes, lifecycle metadata, screenshots and explicit assertions are retained in local RUN evidence. `completed` means controller lifecycle only; CASE pass and unchanged source are checked separately.

## Native insertion compatibility

`document.execCommand("insertText")` remains the Phase 02 insertion mechanism so speech goes through the existing native input/history path. The adapter binds a collapsed bookmark, checks original project/scene/editor/text before insertion, calls the existing before-input adapter, checks command success and canonical readback, and refuses unsafe fallback assignment. Multi-segment final deduplication changed; the editor/history architecture did not.

The API is deprecated/non-standard; browser input-event behavior differs, while its undo-buffer preservation remains a reason it is used in existing applications. [MDN's API documentation](https://developer.mozilla.org/en-US/docs/Web/API/Document/execCommand) confirms these limitations. Current Chrome native insertion/undo/redo is exercised here; this is not evidence for every browser/WebView, IME, huge manuscript or arbitrary history depth. A replacement requires the separately scoped editor contract and verification.

## Outstanding acceptance and limitations

- Physical microphone speech, quiet/rapid words on actual devices, unplug/revoke, suspend/resume and OS sleep/power assertions require hardware acceptance. Browser timers cannot guarantee a physical release deadline while the renderer/OS is frozen. There is no OS power-policy change or wake-lock acquisition.
- Synthetic fan/keyboard fixtures are narrow reproducible tests, not general noise immunity. Real room, door/cough/TV and representative keyboard recordings need validation. WebRTC is not a speaker identifier; background speech may be accepted.
- Speech-to-text and throughput depend on model/hardware. Exact retained PCM proves transport/file integrity, not perfect recognition or word accuracy at a rollover boundary. Long-form/large-manuscript endurance and agreed performance tolerances remain open.
- A forced close/crash can lose RAM-only pending audio; an abandoned host reservation can require host restart. Normal navigation stops/finalizes first, and beforeunload warns. Durable cross-process recovery is not approved or implemented.
- Original runtime traces are bounded and not persisted in project records. Older/reopened recordings can be played and spectrally analyzed but cannot supply missing original VAD/global marker evidence. There is no retrospective VAD recomputation UI.
- Actual OS folder-window/picker interaction and full screen-reader/accessibility acceptance are not established by headless browser tests.
- Round 3 active caret repositioning, manual-edit priority, dotted provisional underline and protected selected replacement remain separately approved editor work. Preserve stop-before-editing. No parallel editor/history.
- Revision-bound manuscript receipts, automatic audio cleanup, shared model-library activation, full refinement, Follow redevelopment and author-facing Recording Studio Analysis remain incomplete/deferred. Round 2 Decisions 14–18 remain unapproved.

## Acceptance register (developer evidence versus remaining gates)

| Case | Evidence / status |
| --- | --- |
| ASD-T01 | Automated exact 4.9/5-second resumption and alternate 1-second endpoint pass. Controlled default endpoints measured 5000.1/5017.7 ms after last confirmed speech. |
| ASD-T02 | Controlled two-segment, 20-second source-pause scenario passed; 500 ms pre-roll on restart, first word recognized, two nonempty files and correct destination. Physical listening remains separate. |
| ASD-T03 | Controlled real elapsed 299/300-second browser-resource test passed; deterministic test also releases capture while save fails. Physical-device/OS sleep acceptance remains open. |
| ASD-T04 | Automated never-spoke arm creates no ASR session/file and releases at 300 s. Controlled idle after speech created no further files. Never-spoke physical 300-second case remains unverified. |
| ASD-T05 | Partial: original, −20 dB and 1.5× fixtures each start one segment and retain sample zero; synthetic silence/fan/keyboard create zero segments. Real rooms, cough/door/TV, clipped-onset and representative devices need acceptance; no general error-rate claim. |
| ASD-T06 | Deterministic 250-second source/rebased sample continuity and controlled decoded FLAC versus ordered submitted PCM pass. Global markers are ephemeral; upstream hardware capture fidelity is a separate gate. |
| ASD-T07 | Automated slow finalization/successor buffering, bounded overflow, failed inference/encoder/save/acknowledgement and idempotent retry pass. The Phase 02 regression RUN above also passed explicit browser save failure/retry. |
| ASD-T08 | Fixed ring and bounded queue pass; real 300-second idle retained no additional files. Renderer heap/task-time and scoped process CPU/working sets measured. Multi-hour endurance/low-resource thresholds remain open. |
| ASD-T09 | Controlled final-head rollover passed: 244.950875 s, contiguous 230 s + 14.950875 s files, exact decoded PCM, original markers, native history and reload. Exact audio continuity is distinct from recognition accuracy at a cut and unlimited endurance. |
| ASD-T10 | Automated ownership locks, stale token/frame rejection, startup cancellation and track-end release pass. The Phase 02 regression RUN above passed navigation drain and original-destination checks. Physical unplug/revoke/suspend/forced-close recovery remains partial. |
| ASD-T11 | Injected alternative adapters and real pinned Moonshine both use the same application lifecycle; provider endpointing is not its authority. Passed in bounded tests. |
| ASD-T12 | Defaults, disk persistence, invalid values and host locks pass; RHS/User Settings share 7-second configuration and restore 5 through the real UI. |
| ASD-T13 | Setup/input test/reload do not arm VAD; native STT authoring passed. The Phase 02 regression RUN above passed both viewports. |
| ASD-T14 | Final deduplication, native undo/redo, exact protected FLAC and project reload pass. The Phase 02 regression RUN above passed Save As/cold reopen. No deletion or revision receipt is claimed. |
| ASD-T15 | Timings/resource measurements reported with scope; mouth-to-visible latency, full OS costs and agreed performance acceptance remain open. |
| WB-T01 | Stored-byte/hash/sample verification, playback/pause/seek and plots passed. Directory inventory/containment uses the existing host boundary; visual Windows Explorer opening remains manual. |
| WB-T02 | Original segment/onset/confirmation/pre-roll markers and decoded sample traces shown. Derived fixture onset retention passed; phoneme annotation and human listening remain partial. |
| WB-T03 | Shares ASD-T01 evidence; no invented five-second timer trace. |
| WB-T04 | Exactly two saved files and an unrecorded idle gap verified in the controlled case. |
| WB-T05 | Shares ASD-T03 browser acknowledgements; actual OS sleep is not inferred from the display. |
| WB-T06 | Synthetic fixture/idle results and bounded allocation measurements pass in scope; actual-room noise and long-term resource acceptance remain partial. |
| WB-T07 | Successor PCM during blocked finalization and recovery tested through the production router; physical slow-disk/endurance remains open. |
| WB-T08 | Controlled final-head rollover passed: 244.950875 s, contiguous 230 s + 14.950875 s files, exact decoded PCM, original markers, native history and reload. |
| WB-T09 | Automated/browser ownership and recovery checks pass in their stated scope; physical device and forced-close scenarios remain open. |
| WB-T10 | Known 16/48 kHz tones, impulse, silence, −6.0206 dBFS amplitude and actual Nyquist tests pass; real seek/playhead exercised. Missing original traces are labeled; retrospective VAD recomputation is not implemented. |
| WB-T11 | Partial: measured observer-open/closed renderer activity and scoped process resources; unchanged ownership and saved output verified. No agreed performance threshold or full paired closed/open/playing benchmark is claimed. |
| WB-T12 | Disposable RUN isolation, unauthenticated/foreign-origin rejection, bounded read-only observation and no private evidence upload verified. Imported CASE JSON retains its own provenance; supervisor verdicts remain separate. |

## Reproduce the controlled cases

Use an external verification workspace and existing Playwright tooling, a verified local model library and the previously installed private runtime. No installer is invoked by these commands. The speech WAV used here is the mono PCM16/16 kHz Beckett fixture with SHA-256 `e5a26b3d29e5b0bc8dbd72c11d16a3808a4ec0ac45b21f12a27d2a2fe5c5ae61`. It and all generated audio/evidence stay local, outside tracked source.

```text
npm run repo -- test --changed --level affected --base 947b535d639c729f57caefd828e9522d43549727
node --experimental-strip-types tools/regression-workspace/vtt-phase03-acceptance.mjs --workspace <verification-workspace> --playwright-root <tooling> --model-root <verified-model-library> --audio-fixture <beckett.wav> --runtime-root <private-runtime> --scenario segments
node --experimental-strip-types tools/regression-workspace/vtt-phase03-acceptance.mjs --workspace <verification-workspace> --playwright-root <tooling> --model-root <verified-model-library> --audio-fixture <beckett.wav> --runtime-root <private-runtime> --scenario rollover
node --experimental-strip-types tools/regression-workspace/dictation-acceptance.mjs --workspace <verification-workspace> --playwright-root <tooling> --model-root <verified-model-library> --audio-fixture <beckett.wav> --runtime-root <private-runtime> --storage-failure
```

Run sequentially: supervisor/browser cases temporarily own this worktree's desktop settings and restore the original bytes in `finally`. Each CASE allocates its own sandbox/manifest/logs through the existing RUN controller. `manual-test-results/workbench-case-summary.json` can be explicitly loaded into the workbench. Do not run fault cases against an author project.

## Changed files and milestone coverage

A defines ephemeral capture/destination contracts and the verified classifier; B implements ring, VAD and clocks; C adds serialized segmentation, recovery and cap rollover; D supplies shared settings and physical resource ownership; E retains native final-only insertion/history; F delivers the observer, reusable analyzer and attributable CASE harness. Implementation exists for A–F. Physical and broader endurance/noise acceptance remains partial as itemized above; this is not an all-cases production sign-off.

Compared with accepted baseline `947b535`, these are the 45 changed paths through documentation closeout. Capture/DSP lives in `services/audio/browser`; host authority in `apps/desktop`; author controls/adapters in `apps/editor`; ephemeral types in `packages/shared-types`; CASE assertions and automated checks remain separate.

```text
apps/desktop/src/dictation-host.ts
apps/desktop/src/http-app.ts
apps/desktop/src/settings.ts
apps/editor/public/adapters/dictation-capture.js
apps/editor/public/adapters/dictation-pcm-worklet.js
apps/editor/public/app.js
apps/editor/public/features/narration/dictation-controller.js
apps/editor/public/features/narration/dictation-manuscript.js
apps/editor/public/features/narration/dictation-panel.js
apps/editor/public/features/narration/dictation-workbench-bridge.js
apps/editor/public/features/narration/dictation-workbench.js
apps/editor/public/shell/editor-chrome.js
apps/editor/public/styles.css
apps/editor/public/vtt-workbench.css
apps/editor/public/vtt-workbench.html
docs/implementation/active/narration-vtt-phase-03-report.md
docs/implementation/active/narration-vtt-phase-03-verification-workbench.md
docs/implementation/active/narration-vtt-phase-03.md
docs/implementation/active/narration-vtt-requirements-and-decision-tickets.md
features.md
packages/shared-types/src/index.ts
packages/shared-types/src/speech-lifecycle.ts
services/audio/browser/audio-visualization.js
services/audio/browser/capture-lifecycle.js
services/audio/browser/listening-session.js
services/audio/browser/segment-router.js
services/audio/browser/spectrum-analysis.js
services/audio/browser/spectrum-worker.js
services/audio/browser/vendor/AUTHORS.libfvad
services/audio/browser/vendor/LICENSE.libfvad
services/audio/browser/vendor/PATENTS.libfvad
services/audio/browser/vendor/README.md
services/audio/browser/vendor/libfvad.wasm
services/audio/browser/webrtc-vad.js
services/audio/src/dictation-engine.ts
test/narration-audio-spectrum-analysis.test.mjs
test/narration-dictation-capture.test.mjs
test/narration-dictation-controller.test.mjs
test/narration-dictation-journal.test.mjs
test/narration-dictation-manuscript.test.mjs
test/narration-listening-lifecycle.test.mjs
test/narration-listening-recovery.test.mjs
test/narration-listening-settings.test.mjs
tools/regression-workspace/vtt-phase03-acceptance.mjs
tools/regression-workspace/vtt-vad-fixtures.mjs
```

## WP-04 integration checkpoint — 3 December 2026

MT-007 was reproduced before correction in Chrome RUN `20261203T044847Z-vtt-wp04-diagnosis-ff963fd5`: the cloned `.editor-inline-format-layer__content` computed both color and text fill to transparent while `.dictation-projecting` hid the native textarea. The screenshot was blank. The replacement also lacked the editor body's padding. Explicit projection text color and mirrored body geometry fix these source-specific causes without showing two overlapping manuscript layers.

MT-008's controller discarded the router metadata and its text session owned one cursor; the bookmark handler excluded all active sessions. WP-04 adds ephemeral anchor IDs, logical sample boundaries, metadata forwarding, offset rebasing, native projected-position hit testing and an active caret. The [execution contract](narration-vtt-phase-03.md#wp-04-execution-and-insertion-anchor-transition-contract-3-december-2026) was written before implementation. No microphone restart, parallel history/persistence, new durable DTO or audio deletion is introduced.

Changed implementation owners: `dictation-manuscript.js`, `dictation-controller.js`, editor `styles.css`, audio `capture-lifecycle.js` and `listening-session.js`. Existing router ordering is reused unchanged. Tests extend manuscript, controller, lifecycle and recovery fixtures; the desktop CSS assertion now distinguishes the base decorative layer from the dictation replacement. `vtt-editor-acceptance.mjs` owns deterministic browser cases through the existing RUN controller. On older controllers it requires an explicitly disposable worktree for legacy local settings and restores those settings on ordinary completion; newer isolated application-data RUNs are supported without changing controller infrastructure.

Targeted supervisor tests passed. Initial dirty FULL `20261203T091634-36e3` passed 155/156; its sole failure was the overbroad CSS assertion, subsequently narrowed and passed in `20261203T091958-28f3`. Browser/real-model RUNs and physical acceptance status are recorded in the [branch-local register](narration-vtt-requirements-and-decision-tickets.md#wp-04-manual-acceptance-register--3-december-2026). The final clean-source checkpoint is recorded below after execution.

Limits: physical author acceptance remains pending for both tickets. Segment cuts retain exact audio samples but can split a spoken word across recognizer sessions; no word-accuracy or physical-device continuity claim follows from deterministic fixtures. Existing bounded queue overflow and RAM-only pending recovery limitations remain. Long-scene partial-update timings exclude browser paint/layout and recognition; bulk creation of a 600-paragraph fixture did not complete before its test was interrupted, prior to dictation. No main merge is performed.

### Clean-source WP-04 verification

Implementation commits: `8eb4867` (MT-007) and `177b2de8ec6398be0f39c70b7eeaacfaa6f015ae` (MT-008 and shared projection finalization). A separate detached `narration-vtt-wp04-verification` worktree tested exactly `177b2de`, excluding all unrelated uncommitted development-worktree work.

- FULL supervisor: **155/155 passed**, report `20261203T093048-5fda` under that verification worktree's `.tools/reports/`.
- Canonical `npm test`: **155/155 passed**; local `.tools/wp04-canonical.log`.
- Clean editor RUN `20261203T093221Z-vtt-wp04-editor-0ddb782c` and linked cold restart `20261203T093256Z-vtt-wp04-cold-reopen-a73267ca`: **passed**, both manifests completed with unchanged source and HEAD `177b2de`. Screenshot/style/geometry assertions cover plain and formatted manuscript text in light/dark on Manuscript and Narration STT. Three final-transition animation-frame checks retain visible canonical text and author marks. Click cases exercise listening, active speech, delayed finalization, earlier/later destinations and visible projected-position mapping. Native undo removes the two delayed speech insertions in order, with no provisional entries; redo restores them.
- The long-scene fixture has **34,930 characters / 120 paragraphs**. One hundred synchronous partial revisions retain the same projection DOM and took **24 ms** on this run. This excludes paint/layout/recognition time and is not an endurance benchmark. Multiple wrapped provisional lines remain within scrollable bounds; final insertion preserves a mid-document viewport. Exact final text survives Save and cold host/browser reopen.

Browser evidence stays under the external verification workspace's `regression-evidence/ABetterNovelAuthoringEnvironment/narration-vtt-wp04-verification/<CASE>/<RUN>/manual-test-results/`. `wp04-acceptance.json` links both source manifests. The test's synthetic capture/backend deliberately holds an old finalization while real browser input/history/persistence run; physical microphone and model word-boundary acceptance are not inferred from it. The separate real-model regression is recorded below.

Real-model regression on the same clean `177b2de` source: RUN `20261203T093341Z-vtt-native-manuscript-dff88adc`, linked cold restart `20261203T093439Z-vtt-cold-reopen-19bae7bb`, **16/16 checkpoints passed**. Existing installed runtime/model and a Chrome fake audio device exercised local recognition, final-only middle/beginning/end insertion, locked capture settings, native undo/redo, verified protected FLAC playback, Save As, cold reopen and external-file preview. No downloads or physical microphone access occurred. The clean worktree remained unchanged. This complements the deterministic anchor-transition cases; it does not claim real-model accuracy across a mid-word relocation cut.

The follow-up closeout commit changes documentation only. Both MT-007 and MT-008 remain **implemented, awaiting the author's personal physical retest**. Unrelated working-tree changes remain unstaged; no main merge or automatic audio deletion was performed.

## WP-03 guided setup integration — 3 December 2026

Source diagnosis at local `d254b2c`: `dictation-panel.js` allowed historical `setupStage > 1` or `setupComplete` to satisfy microphone validation, and those flags also implied refinement choice. `dictation-controller.js` accepted a single meter level above 0.005 and wrote stage progress only after manual stop. Input changes only reset unfinished onboarding. The transport disabled Record when not ready; `panel()` could replace an existing wizard but did not mount a missing one after settings changed. The scene renderer mounted STT transport in the chapter metadata rail. These are source-confirmed defects, corrected in this package.

The WP-04 editor browser driver explicitly seeded `setupComplete:true, setupStage:3` and exposed a `configured()` seam. It intentionally bypassed onboarding. No manifest identifying the author's exact subsequent interactive session was supplied/found in the inspected VTT evidence, so its launch settings cannot be claimed proven. Both the activation defects and the known preconfigured fixture are addressed: the new WP-03 interactive mode always seeds incomplete disposable settings; the editor-only fixture remains explicitly labeled.

Implementation: reusable shared stable-ID accordion/wizard targets; six console sections and persisted pins; enabled setup transport in the narration tabs; device/channel/group-specific versioned evidence and independent refinement preference; sustained PCM/VAD validation with automatic capture/lease release before settings write. The [architecture note](../../architecture/audio-pipeline.md#guided-speech-setup-and-input-validation) records thresholds and measurements. No inference dependency, project-schema/retention change, or WP-04 projection/anchor refactor. Existing optional model management and ordinary Manuscript controls remain available.

Development-worktree verification (includes preserved, unrelated dirty application-data work): supervisor FULL **156/156** at `20261203T142944-6174`; subsequent controller cancellation/pin changes are checked again at the integration checkpoint below. Guided browser RUN `20261203T143109Z-vtt-wp03-guided-setup-cab3bc05` passed 10 checkpoints with first-use/model/refinement/narrow-console screenshots and linked cold restart. WP-04 editor RUN `20261203T143240Z-vtt-wp04-editor-36d18d9c` and cold RUN `20261203T143316Z-vtt-wp04-cold-reopen-bb15ebb9` passed visibility, active click/anchor, native undo/redo and exact Save/reopen checks. Its 34,930-character scene reused projection DOM for 100 partials in 16.6 ms scripting time (excludes paint/recognition). Final clean-source integration results follow below.

Physical microphone, gain usability, broader room-noise discrimination and guided setup acceptance remain **pending the author's personal retest**. The bundled classifier is not a guarantee against all sustained background speech/noise. Legacy flags intentionally require a one-time genuine validation/preference choice; browser-origin/profile device identity changes may also require revalidation. Existing protected recordings, deferred refinement execution and bounded backlog/recovery limitations remain unchanged. No push/merge is performed.

Final development-worktree real-model regression: RUN `20261203T144027Z-vtt-native-manuscript-d2309c69`, linked cold restart `20261203T144148Z-vtt-cold-reopen-749a3113`, **16/16 checkpoints passed**. Existing installed runtime/model and Chrome fake speech device exercised actual local inference, native insertion/history, protected FLAC playback, settings locks, Save As, cold reopen and external-file preview. Older recording CASE selectors now account for accordion visibility, automatic input acceptance and permission/readiness differences on a new browser origin. No download or physical microphone access occurred.

### Final clean-source WP-03 verification — recorded 4 December 2026

Implementation commits: `320a194c181267adfdf5b33eb3cc106dfa8e3846` (guided setup, signal validation, pinnable sections and transport) and `e0d4e63082167e7e85033e7458e794211bdde080` (wizard scrolling after the settings layout settles and transient validator release). Both preserve local WP-04 ancestry. All pre-existing added/deleted lines in the development worktree were compared against the initial snapshot and verified unchanged and unstaged after the implementation commit.

The detached `narration-vtt-wp03-verification` checkout tested exactly `e0d4e63`, excluding unrelated uncommitted application-data/persistence work:

- FULL supervisor: **155/155 passed**, report `20261203T144744-997b`, under that worktree's `.tools/reports/`. No separate canonical `npm test` run is claimed for WP-03.
- Guided browser RUN `20261203T144609Z-vtt-wp03-guided-setup-43b461d5`: **10/10 checkpoints passed**, with unchanged source. Fresh entry, enabled setup transport, real PCM/VAD automatic acceptance and release, no manuscript/recording creation, persisted pins, rerender stability, explicit preference/Finish, reopening, channel invalidation, cancellation/retry, narrow highlights and wizard-directed scrolling were checked.
- Linked cold restart `20261203T144649Z-vtt-wp03-cold-reopen-5f11f7c4` completed successfully, preserving legitimate onboarding and pins without automatic capture.
- Screenshots `01-first-use.png`, `02-microphone-accepted.png`, `03-refinement.png`, `04-configured.png` and `05-narrow-highlight.png` are in the guided RUN's `manual-test-results/`. `03-refinement.png` was visually inspected after the final scroll correction: its section header and preference action are visible. `wp03-acceptance.json` links the cold RUN.

Evidence remains in the external verification workspace under `regression-evidence/ABetterNovelAuthoringEnvironment/narration-vtt-wp03-verification/<CASE>/<RUN>/`. The development-worktree real-model and WP-04 browser results above remain separately attributed; they preceded the final scrolling correction and are not presented as clean-source reruns at `e0d4e63`.

The initial clean browser run exposed a target-scroll ordering defect: unlocking settings after model verification changed the height above the newly expanded section. The fix defers target scrolling until the rendering frame after both settings updates, preserving ordinary-update expansion and scroll behavior. The corrected clean browser run and final FULL supervisor run passed.

Author acceptance uses `vtt-setup-acceptance.mjs --interactive`, with disposable incomplete onboarding settings and the existing isolated runtime/model. Its current URL, RUN manifest and settings path are written to the worktree-local `.tools/wp03-interactive.json`; machine-specific launch details remain outside tracked documentation. No fake microphone or precompleted onboarding flags are used in interactive mode. **Physical microphone and guided setup acceptance remain pending the author's personal retest.** No push or main merge was performed.

### MT-009 four-stage physical-test amendments — 4 December 2026

The author confirmed the prior three-stage wizard functioned, but its completion message contradicted the correctly enforced unsaved-project recording guard. `dictationReadiness` now exposes the existing current-project package eligibility; `dictationSetup` evaluates Project, Microphone, STT Model and Refinement in that order and requires operational readiness before completion. The project guide dispatches the existing `save-project-file-as` action. Context synchronization refreshes the wizard after save/cancel/project changes. No project-saving logic, settings fields or schema migration were introduced: legacy numeric setupStage remains a compatibility hint, while current stages derive from real state. Existing validation, model choices, deferred preference and persisted completion are retained independently of project readiness.

The transport uses the same completion projection, becomes green while the completed overlay is visible, and retains its tab-row placement. A scalable monochrome microphone icon follows neutral/green/red colors with tinted backgrounds; red requires actual capture, not a pending start command. Both the centred completion button and cross dispatch the existing guarded finish action and leave capture inactive. Incomplete setup cannot finish. Refinement execution remains deferred; existing model-management controls are retained.

Verification on the development worktree (including preserved unrelated dirty application-data work): FULL supervisor **156/156**, report `20261203T202754-a835`. Guided browser RUN `20261203T202726Z-vtt-wp03-guided-setup-dc43fa0f` passed 10 checkpoint groups, now including exactly four stages, real Save As cancellation and success, green transport before dismissal, central-button dismissal and cross dismissal, existing input validation/pins, changed channel/cancel/retry, and cold reopen. `04-four-stage-complete.png` was visually inspected. Focused projection tests additionally cover current-project invalidation without changing machine configuration and failed-start color behavior.

WP-04 browser regression RUN `20261203T202828Z-vtt-wp04-editor-40e812aa` and cold reopen `20261203T202902Z-vtt-wp04-cold-reopen-6c9d8db2` passed visibility, live cursor relocation, delayed anchor retention, native undo/redo, Save and exact cold reopen. The 34,930-character scene reused projection DOM for 100 updates in 15.9 ms scripting time; this excludes paint/recognition. No new physical microphone acceptance or real-model word-accuracy claim is made. Full automated audio/persistence coverage passed; the author must personally retest the amended wizard/transport. The updated interactive RUN is discoverable through `.tools/wp03-interactive.json` and starts with a genuinely unsaved project and incomplete onboarding.

Author presentation follow-up (4 December 2026): restored the original classical 🎙 glyph and compact button geometry at the author’s request. The four-stage readiness calculation, state colours, wording, transport placement and completion controls are unchanged. This is a presentation-only adjustment.


### Author acceptance — 14 December 2026

The author reported "Test looks good" and requested a push for review after testing source `a7e230d1cd27ac97b349f4b4af9c3ba51da5ad4d` in interactive RUN `20261214T124040Z-vtt-wp03-author-first-use-9f533b2c`. This records acceptance of the amended four-stage guided setup and restored classical microphone button with its colour and wording behaviour. Earlier pending statements describe their historical checkpoints. This acceptance does not establish exhaustive room-noise, device, endurance or unrelated WP-04 acceptance. The acceptance commit changes documentation only; the RUN records the tested source and local working-tree provenance.


## WP-05 retention and resource optimisation - 15 December 2026

WP-05A/B are implemented and developer-verified: RAM-only is the default production lifecycle, and both settings surfaces share four persistent retention choices. WP-05C preserves protected recordings; **automated cleanup remains gated**. Physical microphone/endurance acceptance and power measurement were not performed for WP-05. Earlier author acceptance above concerns WP-03, not this change.

### Source authority and ownership

The requested local and remote `feature/narration-vtt` both resolved to `af40f0ea3a19941c06640413b488167529a53f11`. Remote default HEAD observed at investigation was `c2867be` (not the implementation base). The original VTT worktree contained unrelated uncommitted application-data/persistence/settings work. Implementation used the isolated local branch/worktree `feature/narration-vtt-wp05` / `narration-vtt-wp05`, based on the exact requested SHA. The original worktree was preserved; no remote push, main merge, reset or rebase was performed.

Final executable source: `5e06cad7dc59ad0ad8a40e9457e559e1aa9ec499`. This report/register closeout changes documentation only. Cohesive local commits cover the bounded RAM lifecycle (`0ec2595`), comparative RUNs (`48b7939`), progressive-save integration (`733f647`), model capabilities (`d8322b4`), protected publication ordering (`73c9a68`), recovery assertions (`25cbe43`), publication telemetry (`94832c8`), incomplete-speech messaging (`9d2bd3c`) and workbench CASE attribution (`5e06cad`).

Retention preference is app/machine state in existing desktop speech settings. No supported project retention override contract exists in this baseline; no speculative project field or migration was added. Host-bound policy, original destination/anchor, pending final events and retries are session/recovery state. Explicitly retained recordings remain semantic project assets with the existing speech schema and relative paths. Historical recordings are not migrated or deleted. Save As copies retained assets; RAM-only saves/copies manuscript text without creating recording records. Machine settings remain outside portable packages.

### Delivered behaviour and safeguards

- Audio engine RAM-only sessions keep bounded recognition/transport state without accumulating accepted recording PCM. They skip recording encode, decode verification, recording checksums and publication. Transport integrity and duplicate-frame protection remain. Readiness, wizard, runtime probe, arm and segment start require FLAC only for retained audio.
- Shared typed finalization distinguishes text-only from retained audio. Router/host retain identity, original anchors, final events, idempotent stop/ack retries, bounded backpressure, rollover and release ordering. No fake path, empty recording or project audio record is created for text-only completion.
- Newly finalized RAM-only utterances use native manuscript transactions and existing verified project saving independently of audio segment completion. The shell permits this save reason without recursively stopping capture. Failed insertion/save remains pending for retry; no disk fallback is introduced. Retained mode preserves ordinary autosave and publishes protected bytes before speech metadata save, so a save failure cannot prevent audio publication.
- User Settings and RHS offer RAM-only, protected until durable manuscript save, until refinement acceptance plus durable save, and manual deletion. Host validation freezes policy at arm and across successor segments; settings remain locked through unresolved finalization/recovery. Unset preferences default to RAM-only. Invalid values and attempted mid-session mutations are rejected.
- Temporary choices explicitly disclose that cleanup is gated and currently keep protected audio indefinitely. Existing verified saves and host acknowledgements are not revision/event/destination-bound deletion receipts. No deletion is triggered by inference, failed/unrelated saves, rejected refinement, unresolved references or resource pressure. Quota/usage-warning gaps remain future requirements.
- Capability metadata distinguishes live STT, contextual text refinement and secondary audio transcription, including input modality and retained-audio requirements. Moonshine remains live audio STT; Whisper is identified as secondary audio transcription with deferred execution. Incompatible live-model/policy requests are refused without silently enabling retention. No new inference runtime, refinement engine, Worldbuilding retrieval or Follow redevelopment was added.
- RAM-only messaging explains that unrecognized speech and crash-lost audio cannot be recovered. Recognized pending text is recoverable only within existing session/save mechanisms. Workbench text-only completions say no audio asset is expected and expose bounded resource telemetry without reporting a missing recording.

### Automated verification and controlled RUNs

Final supervisor command: `npm run repo -- test --changed --base af40f0ea3a19941c06640413b488167529a53f11 --level affected`. Conservative escalation selected FULL: **155/155 passed**, report `20261215T022420-7a25`, source `5e06cad7dc59ad0ad8a40e9457e559e1aa9ec499`. Reports remain worktree-local under `.tools/reports/`; no separate canonical `npm test` run is claimed.

Focused coverage includes 240 seconds of bounded mock RAM capture, frame retries, zero codec/publication work, readiness without FLAC, policy normalization/persistence/locking, inference failure without fallback, lost finalize/ack responses, pending-save retries without duplicate insertion, original destination rejection and manuscript persistence failures. Existing deterministic capture/deadline tests include the idle-release contract. No new real-time 300-second idle RUN was performed for WP-05; the short comparative CASE deliberately stops after segmentation, and the long CASE stops after rollover.

All browser cases use disposable packages, the existing private runtime and installed model, and Chrome's fake microphone WAV. Real-model cases execute local Moonshine recognition; the native editor case uses a synthetic recognition backend to isolate delayed finals/caret/history. None is physical microphone acceptance. No runtime/model download was needed.

Evidence root, relative to the external verification workspace: `regression-evidence/ABetterNovelAuthoringEnvironment/narration-vtt-wp05/<CASE>/<RUN>/`. Inspect `run-manifest.json`, `runtime-logs/log-session.json` and `manual-test-results/*acceptance.json` together. RUN lifecycle completion alone is not CASE acceptance. The manifest/runtime run ID, source SHA, source identity and process ID were checked for agreement; successful drivers recorded unchanged source identity.

| CASE / result | RUN | Executed source |
| --- | --- | --- |
| RAM-only silence segments, 12 checkpoints | `20261214T174401Z-vtt-wp05-ram-only-segments-642bede0` | `733f64769f9afa322c3b83d8903b649cf7b4265c` |
| Retained silence segments, 12 checkpoints | `20261214T174619Z-vtt-wp05-manual-deletion-segment-1beea9c8` | `733f64769f9afa322c3b83d8903b649cf7b4265c` |
| Native editor/anchors/history, 5 checkpoints | `20261214T175129Z-vtt-wp04-editor-6ff44799` | `25cbe4376badbf72354d9df1c62074e8e04bc50a` |
| Retained save-failure/retry regression, 17 checkpoints | `20261214T175425Z-vtt-native-manuscript-262fe532` | `9d2bd3c810c973c36c464aa64bd7bed6aac1fded` |
| RAM-only continuous rollover, 11 checkpoints | `20261214T175622Z-vtt-wp05-ram-only-rollover-2725ed61` | `9d2bd3c810c973c36c464aa64bd7bed6aac1fded` |
| Retained continuous rollover, 11 checkpoints | `20261215T021448Z-vtt-wp05-manual-deletion-rollove-58596c26` | `9d2bd3c810c973c36c464aa64bd7bed6aac1fded` |
| Final RAM-only/workbench import, 13 checkpoints | `20261215T022650Z-vtt-wp05-ram-only-segments-b660c237` | `5e06cad7dc59ad0ad8a40e9457e559e1aa9ec499` |

Each successful browser CASE links a fresh cold host/browser RUN after Save As/reopen. In table order: `20261214T174551Z-vtt-wp05-ram-only-cold-965abeb0`, `20261214T174817Z-vtt-wp05-manual-deletion-cold-34aef4b2`, `20261214T175206Z-vtt-wp04-cold-reopen-df4dbfc7`, `20261214T175551Z-vtt-cold-reopen-5e8a4d48`, `20261214T180130Z-vtt-wp05-ram-only-cold-ffb2b371`, `20261215T022011Z-vtt-wp05-manual-deletion-cold-97fcab35`, and `20261215T022839Z-vtt-wp05-ram-only-cold-3ca5a056`.

Checks include native middle insertion, exact saved text, undo/redo, retained playback/decoded sample equality, Save As asset ownership, cold retention preference, explicit rearm and microphone/context/worklet release. The retained regression also covers protected bytes after injected package-save failure, retry registration, collapsed RHS and external-file preview without publishing another recording. The editor fixture exercises delayed final anchors and active caret clicks in a 34,930-character scene; 100 partial updates reused projection DOM in 16.3 ms scripting time (excludes rendering/recognition). Final RAM screenshot inspection confirmed native insertion, active capture and the locked RAM-only control.

Diagnostic runs remain preserved: `20261214T174125Z-vtt-wp05-ram-only-segments-79530f68` exposed the shell's progressive-save stop recursion, corrected in `733f647`; `20261214T175256Z-vtt-native-manuscript-7534f192` exposed an overly narrow recovery-status assertion, corrected before the successful 17-checkpoint run. An intermediate supervisor run was invalidated by source changes during its RUN-provenance test; clean-source reruns passed. Workbench summary exports before `5e06cad` had incorrect/unsupported CASE labels; their raw acceptance data remains usable, but those exports are not claimed as valid playback/CASE acceptance. The final RUN imports supported WP05 CASEs with Running status while executing, then exports results after assertions; it does not fabricate a passing verdict.

### Comparative resource measurements

Both long runs used identical generated WAV SHA-256 `b180c4991973a9a562176da3712856918d7262d516105039ad0e0fb31abe082a`, derived from source fixture SHA-256 `e5a26b3d29e5b0bc8dbd72c11d16a3808a4ec0ac45b21f12a27d2a2fe5c5ae61`. Both first segments contain exactly 3,680,000 samples (230 seconds at 16 kHz), with contiguous rollover checked. Subsequent tail lengths differ because explicit Stop is driven by browser observation, not a shared sample boundary.

| First 230-second segment / capture measure | RAM-only | Manual retention |
| --- | ---: | ---: |
| Recording PCM high-water, bytes | 0 | 7,360,000 |
| Recording encode / verify / publish calls | 0 / 0 / 0 | 1 / 1 / 1 |
| Encoding / verification time, ms | 0 / 0 | 484.2 / 433.6 |
| Encoded audio bytes | 0 | 3,112,357 |
| Segment finalization, ms | 419.8 | 1,333.7 |
| Recognizer cumulative CPU time, ms | 165,390.6 | 180,203.1 |
| Node host RSS high-water, bytes | 179,777,536 | 148,209,664 |
| Capture queue high-water, samples | 63,040 | 83,520 |
| First canonical manuscript text after arm, ms | 4,093 | 5,288 |
| Renderer observation / task CPU, seconds | 249.18 / 38.87 | 251.68 / 28.18 |
| Renderer heap start / end, bytes | 47,950,576 / 72,403,744 | 63,070,400 / 64,085,732 |

The retained tail adds 225,577 encoded bytes and one encode/verify/publication: two original FLAC files total **3,337,934 bytes**, copied again by Save As. RAM-only produces zero audio files in original and copied packages. These are logical file sizes/publication counts, not physical operating-system write traffic. RAM tail finalization was 68.9 ms; retained tail 873.4 ms, with different tail lengths.

The shorter equivalent pair at `733f647` has exactly 240,320 and 245,440 samples per segment in both policies. RAM finalization was 21.1/18.3 ms versus retained 777.8/785.0 ms. Retained PCM high-water was 480,640/490,880 bytes, codec work approximately 372-386 ms encoding plus 370-375 ms verification per segment, and audio files totaled 271,923 bytes. RAM recording PCM, codec work and audio bytes were zero. Queue high-water was 47,680 versus 60,480 samples.

Short RUN process sampling (`process-resources.json`) took 20 observations at roughly two-second intervals from the manifest-owned host process tree. Node mean working set was 147,797,606 versus 147,674,931 bytes (RAM/retained); maximum observed working set was 163,926,016 versus 156,983,296, and reported process peak working set was 180,260,864 versus 181,170,176. Python child maximum observed working set was 194,330,624 versus 191,668,224 bytes. Child lifetimes/probes differ, so these samples are not a controlled sustained-model-memory comparison.

Scope: host RSS excludes the Python recognizer and Chromium; recognizer CPU is adapter cumulative process CPU including startup/model work, not total-machine CPU. Renderer task CPU covers the observed browser interval and includes manuscript saving/workbench activity. Queue counts exclude the fixed 16,000-byte VAD ring and up-to-32,000-byte transport batch copy; the configured queue bound is 320,000 samples plus one triggering 320-sample frame. Recognition runtime context remains model-owned memory. No sustained unbounded recording-PCM growth was observed in RAM-only.

**The demonstrated saving is audio-specific:** no retained recording buffer, codec finalization or audio files. These single-run timings do not prove total CPU or process-memory improvement: RAM-only had higher host RSS and renderer task CPU in the long pair. Browser saving, garbage collection and machine load differ. No power consumption was measured; no measured power-saving claim is made.

### Remaining dependencies and recommendations

WP-06 should establish an existing-persistence receipt binding project identity, destination generation, saved revision and corresponding final event/anchor transactions to each retained recording. Only then implement safe temporary cleanup, unresolved-reference checks, quota/warnings and explicit storage management. Test unrelated saves, Save As/project switches, failed readback, cancelled/rejected refinement and recovery before enabling deletion. Investigate coalescing verified RAM-only saves to reduce renderer work without weakening durability or inventing parallel persistence.

WP-07 should implement contextual text refinement through declared capabilities and the existing provider boundary, using paragraph, chapter, manuscript, character, location and stored vocabulary context. Keep review/acceptance, native history and corresponding durable save explicit. Audio retranscription remains a separate optional capability requiring available retained/imported audio; never enable recording implicitly. Narration Follow stays banked.

Outstanding acceptance: physical microphone/channel/noise/usability and long-session endurance on target hardware; OS sleep/power interruption; measured total resource impact across repeated controlled runs; and any new refinement/cleanup functionality. The verified RAM-only path intentionally has no crash-recoverable audio. No WP-05 physical acceptance or production deletion guarantee is inferred from developer fixtures.
