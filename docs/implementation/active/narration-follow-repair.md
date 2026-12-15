# Narration Follow — repair and consolidation

**Status:** WP1 (make it work) and WP2 (smooth motion) first pass implemented on `feature/narration-follow-repair`. The author reviewed it with a physical microphone in an interactive instance (RUN `20261215T061645Z-nf-repair-19411d78`) and approved merging into `feature/narration-vtt-wp05` on 15 December 2026. Per-test results for the list below were not individually recorded.
**Base:** `feature/narration-vtt-wp05` @ `20bc627` (WP-05 RAM-only dictation). Narration Follow code was identical on `main`-derived and wp05 branches at audit time.
**Updated:** 15 December 2026

## Execution contract

- **Goal:** Narration Follow tracks a narrator reliably and moves the page smoothly, before any layout/surface redesign.
- **Read first:** this file; `agents/AudioVoiceAgent.md`; `features.md` Feature 04 (bounded); the files named in the ticket being worked.
- **Required outcome per ticket:** behaviour change + focused tests + supervisor pass; author-facing changes reflected in Feature 04.
- **Non-goals (this contract):** merging Narration/Dictation surfaces; replacing the aligner wholesale; changing take storage format; moving Follow into `services/audio`.
- **Verification:** `npm run repo -- test --changed --level affected --base 20bc627`; scripted in-app smoke (below); physical read-through by the author.

## Root causes found (evidence)

| # | Symptom | Cause | Evidence |
| --- | --- | --- | --- |
| RC1 | Jerky steps | The 120 ms step planner moved ≥0.75 line per step, and each step was written with `behavior: "auto"` while `.scene-editor-codeframe` has CSS `scroll-behavior: smooth`. Every step started a browser smooth-scroll that the next step interrupted. | Scroll-write tracing in headless Chrome: controller writes read back unchanged until `behavior: "instant"`. |
| RC2 | Page parks, then lurches | The words-per-minute reading rate was converted to lines with a characters-per-line model, which read ~45% too fast (16 vs 11 lines/min). | Evidence timeline: line advances every 4.5–6.3 s against an estimated 15–17 lines/min. |
| RC3 | Follow freezes mid-scene ("recovering") | The stored `scene.blocks` had drifted from `editorText` (7,173 vs 9,176 characters in the dev project). Block-derived offsets ran ~55 characters behind the displayed text, and a paragraph split at a single newline stranded the aligner. | Offline replay with the real project blocks: base gets stuck at 43 s with confidence 0.71 and a growing lag. The fix keeps zero lag. |
| RC4 | Search band wrong on long scenes | The visible-range estimate (characters per line) drifted ~300 characters behind the real viewport. | Logged estimated range against the narrator's offset. |
| RC5 | Follow silently dies | Web Speech fatal errors were restarted in a loop, sidecar non-OK responses were ignored, and frames queued behind a busy sidecar were dropped from live decoding. | Code audit (Codex F1/F3), now covered by unit tests. |
| RC6 | Stop ignored, ghost takes | Stop during start-up was ignored, there was no ownership re-check after awaiting tracker creation, and the take kept recording after leaving the pane. | Code audit (F7/F2), now covered by unit tests. |
| RC7 | Line label stuck | The label used the cumulative coverage start instead of the live tracking span. | Code audit (F12). |

The stored-block drift in RC3 is a **persistence data-integrity issue**. Follow now defends against it, but its origin (how blocks and `editorText` diverged) is not investigated here. See NF-T12.

## Decision register

| ID | Status | Decision |
| --- | --- | --- |
| NF-D01 | Agreed | Fix core functional behaviour before any layout or surface change. |
| NF-D02 | Agreed | The author-observed symptom is jerky motion while tracking keeps up, so smooth motion is the top fix after the baseline. |
| NF-D03 | Agreed, implemented | Leaving the Narration pane during a take ends it: a recording take is saved, a starting take is cancelled. A confirmation prompt is not implemented. |
| NF-D04 | Provisional default, implemented | Scroll model: continuous teleprompter, with the spoken line anchored 42% down the viewport. Page-turn mode could be a later setting. **Needs author confirmation.** |
| NF-D05 | Provisional, implemented | A manual scroll during a take pauses auto-follow for 4 s, then follow resumes. **Needs author confirmation.** |
| NF-D06 | Pending | Is Browser Web Speech (cloud recognition in Chrome) acceptable for Follow? For now it stays the preferred live provider, with automatic failover to local Sherpa. |
| NF-D07 | Deferred | One manuscript surface with explicit modes (double-click to edit from Narration; mode-specific RHS tools) versus separate panes. Constraints: the mode is always visible; editing during a take is explicit (stop, or pause and mark a break); double-click collisions are resolved; edits mark takes stale; resume from the edited spot. Decide after functional acceptance. |
| NF-D08 | Provisional, implemented | When the stored blocks drift from `editorText`, Follow aligns against the displayed text. Stored block IDs are kept where the text matches. Text-only paragraphs get runtime IDs and never become saved take anchors; finalization falls back to the armed verse. |
| NF-D09 | Pending | Still to grill: Follow for rehearsal as well as takes; highlight granularity; deviation and resync behaviour; crossing scene and chapter boundaries; latency targets; engine choice (Moonshine vs Sherpa) and manuscript-biased recognition; take format (lossless 48 kHz/24-bit, EC/NS/AGC off); mic profile; forced alignment vs Whisper; misread and pickup detection. |

## Tickets

| Ticket | WP | Status | Scope |
| --- | --- | --- | --- |
| NF-T01 | WP2 | Done | Continuous rAF scroll controller (`narration-follow-scroll-controller.js`): velocity smoothing, drift from the last advance with lead carry-over, soft lead cap, forward-only, manual hold, far-jump snap. Replaces `narration-viewport-tracker-service.js`. |
| NF-T02 | WP2 | Done | Reading velocity measured from on-screen evidence; the WPM estimate is only a prior. |
| NF-T03 | WP2 | Done | Scroll writes use `behavior: "instant"` (RC1). |
| NF-T04 | WP2 | Done | One measured offset-to-screen geometry for the scroll target and the aligner's visible band (`resolveTextareaWordGeometry`). The estimate remains as a fallback. |
| NF-T05 | WP1 | Done | Align against the displayed text when blocks drift; runtime-only block IDs are excluded from saved anchors. |
| NF-T06 | WP1 | Done | Web Speech fatal-error handling and runtime failover to the running local Sherpa tracker. |
| NF-T07 | WP1 | Done | Sidecar failures surfaced in the tracker status; queued PCM coalesced (≤3 s) instead of dropped from live decode. |
| NF-T08 | WP1 | Done | Start-up race: ownership re-checks, Stop honoured during start-up, a second record press cancels. |
| NF-T09 | WP1 | Done | Line label uses the live tracking span; leaving the Narration pane ends the take. |
| NF-T10 | WP0 | Partial | A scripted-recognizer smoke run and an offline aligner replay exist as scratch tools. Promote them to repository tooling: a replay fixture format plus a CASE for the RUN controller. |
| NF-T11 | WP2 | Open | Remove dead display-lead metadata (`createNarrationFollowLeadSelection` `displayLead*`) and the unused viewport-pulse remnants in the feature docs. |
| NF-T12 | — | Open (persistence) | Investigate how `scene.blocks` diverged from `editorText` in saved projects, and repair at the source. Owner: PersistenceAgent scope. |
| NF-T13 | WP3 | Open | Normalized recognition-event adapter behind a flag; Moonshine vs Sherpa replay comparison. |
| NF-T14 | WP4 | Open | Shared capture/ownership/lease transport with Dictation; live recognition separate from take publication. |
| NF-T15 | WP5 | Open | Explicit re-anchor and staged recovery (backward resync, skips). |
| NF-T16 | WP6 | Open (separate approval) | Original-quality take sink and retention. |
| NF-T17 | WP7 | Open | Surface/mode decision (NF-D07), plus physical and endurance acceptance. |

## Verification so far

- **Supervisor:** FULL 156/156 (`20261215T055615-ed6c`) before the final anchor-guard test additions, then FULL 156/156 on the committed source (`20261215T090845-2ca7`).
- **In-app smoke** (not an acceptance RUN): headless Chrome with a fake microphone and a scripted recognizer reading the scene verbatim at 160 wpm for 90 s, same scene and start point on both builds:

| Metric | Base `20bc627` | This branch |
| --- | --- | --- |
| Lost-lock ("recovering") events | 107 (stuck for the final ~50 s) | 2 (start-up only) |
| Longest still period while reading | 50.7 s | 1.5 s |
| Largest steady-state frame step | 13 px | 2 px |
| Steady-state frames stepping more than 2 px | 40 | 0 |
| Spoken line position (fraction of viewport height) | 0.36–0.60, then off-screen | 0.24–0.53 |

- **Author review (15 December 2026):** side-by-side interactive instances of this branch and `20bc627`, created through the RUN controller with an original 1,128-word passage. The author approved the follow behaviour; individual results for tests 7–12 were not recorded and remain open evidence.
- **Found during review (not caused by this branch):** the `20bc627` host exited on an uncaught `Request body too large.` error from `apps/desktop/server.mjs` `readRequestBody` (25 MB limit), so a single oversized request stops the whole host instead of returning an error. The same code is on this branch. Tracked separately.

## Draft feature test list (for acceptance)

1. Read a full scene aloud: the page glides continuously with no visible steps, and the spoken line stays in the upper-middle of the view.
2. Pause for 5 s mid-sentence: motion eases to a stop without scrolling past unread text, then resumes smoothly.
3. Re-read the previous sentence: the page does not scroll backward.
4. Skip ahead one paragraph: follow re-acquires within a few words and glides (or snaps for large jumps) to the new place.
5. Scroll by hand during a take: the page stays where you put it for about 4 s, then follow resumes.
6. Read across a paragraph break and a single line break: no freeze, and the label line number advances.
7. Disconnect the network mid-take (Web Speech in Chrome): the status reports the failover and follow continues on local Sherpa.
8. Stop the Sherpa sidecar mid-take: the tracker status reports an error within about 3 chunks.
9. Press record, then press it again before the microphone prompt completes: the take is cancelled and no recording is saved.
10. Switch to Manuscript or World during a take: the take is saved and recording stops.
11. Start a take in a scene whose stored blocks are stale: highlight and scroll sit on the spoken words, and the saved take anchors to the armed verse (or a real block).
12. 20-minute take: no drift accumulation, no growing lag, and acceptable CPU.
