// Intent: verify narration-follow scrolling is continuous (no per-frame jumps), forward-only, eases to rest
// when the narrator pauses, yields to manual scrolling, and snaps rather than animating across pages.
import assert from "node:assert/strict";

import { createNarrationFollowScrollController } from "../apps/editor/public/features/narration/narration-follow-scroll-controller.js";

const LINE = 24;
const FRAME_MS = 1000 / 60;

// Drive the controller like the browser frame loop would: write each returned scrollTop back as applied.
function runFrames(controller, { fromMs, toMs, scrollTop }) {
  let current = scrollTop;
  const deltas = [];
  for (let nowMs = fromMs; nowMs <= toMs; nowMs += FRAME_MS) {
    const result = controller.step({ currentScrollTop: current, nowMs });
    if (result.scrollTop != null) {
      deltas.push(result.scrollTop - current);
      current = result.scrollTop;
      controller.confirmApplied(current);
    } else {
      deltas.push(0);
    }
  }
  return { scrollTop: current, deltas };
}

export function runNarrationFollowScrollControllerTest() {
  // Steady narration at 14 lines/min. Recognition events arrive every ~600 ms (as interim results do), but
  // the evidence target only changes in whole-line steps when the matched word wraps to a new visual line.
  // The viewport must glide, never jump by a large fraction of a line.
  {
    const controller = createNarrationFollowScrollController();
    let scrollTop = 0;
    let maxFrameDelta = 0;
    let movingFrames = 0;
    let totalFrames = 0;
    const eventIntervalMs = 600;
    const durationMs = 12 * 4300;
    for (let nowMs = 0; nowMs < durationMs; nowMs += eventIntervalMs) {
      const lineIndex = Math.floor((nowMs / 60000) * 14);
      controller.observe({
        sceneId: "scene-1",
        targetScrollTop: lineIndex * LINE,
        currentScrollTop: scrollTop,
        lineHeight: LINE,
        linesPerMinute: 14,
        maxScrollTop: 10_000,
        viewportHeight: 600,
        nowMs,
      });
      const run = runFrames(controller, { fromMs: nowMs, toMs: nowMs + eventIntervalMs - FRAME_MS, scrollTop });
      scrollTop = run.scrollTop;
      for (const delta of run.deltas) {
        maxFrameDelta = Math.max(maxFrameDelta, Math.abs(delta));
        movingFrames += delta > 0 ? 1 : 0;
        totalFrames += 1;
      }
    }
    // Old stepper: >= 0.75 line (18 px) per visible move. Continuous motion: well under 1 px per frame.
    assert.equal(maxFrameDelta < LINE * 0.1, true, `max per-frame delta ${maxFrameDelta}px should be sub-line`);
    // Motion is spread across most frames rather than bunched into a few steps.
    assert.equal(movingFrames / totalFrames > 0.6, true, `moving frame ratio ${movingFrames / totalFrames}`);
    // Viewport tracks the evidence: after 11 lines of evidence it is within ~1.5 lines of line 11.
    assert.equal(Math.abs(scrollTop - 11 * LINE) < LINE * 1.5, true, `scrollTop ${scrollTop} tracks evidence`);
  }

  // Regression from the in-app smoke run: the words-per-minute prior said ~16 lines/min while the narrator
  // actually advanced ~11 lines/min, so drift hit its cap early and the page parked for ~2 s per line.
  // Velocity measured from evidence must remove those stalls.
  {
    const controller = createNarrationFollowScrollController();
    let scrollTop = 0;
    let stillMs = 0;
    let longestStillMs = 0;
    const trueLinesPerMinute = 11;
    for (let nowMs = 0; nowMs < 60_000; nowMs += 450) {
      const lineIndex = Math.floor((nowMs / 60000) * trueLinesPerMinute);
      controller.observe({ sceneId: "s", targetScrollTop: lineIndex * LINE, currentScrollTop: scrollTop, lineHeight: LINE, linesPerMinute: 16, maxScrollTop: 10_000, viewportHeight: 600, nowMs });
      const run = runFrames(controller, { fromMs: nowMs, toMs: nowMs + 450 - FRAME_MS, scrollTop });
      scrollTop = run.scrollTop;
      if (nowMs < 20_000) continue; // let the measured velocity settle
      for (const delta of run.deltas) {
        stillMs = delta > 0.001 ? 0 : stillMs + FRAME_MS;
        longestStillMs = Math.max(longestStillMs, stillMs);
      }
    }
    const snapshot = controller.getSnapshot();
    const measuredLinesPerMinute = (snapshot.measuredVelocity / LINE) * 60;
    assert.equal(Math.abs(measuredLinesPerMinute - trueLinesPerMinute) < 1.5, true, `measured ${measuredLinesPerMinute} lines/min`);
    assert.equal(longestStillMs < 400, true, `longest stall ${longestStillMs}ms`);
  }

  // Backward evidence (re-read, weaker match) never pulls the page up.
  {
    const controller = createNarrationFollowScrollController();
    controller.observe({ sceneId: "s", targetScrollTop: 240, currentScrollTop: 0, lineHeight: LINE, linesPerMinute: 14, viewportHeight: 600, nowMs: 0 });
    let { scrollTop } = runFrames(controller, { fromMs: 0, toMs: 3000, scrollTop: 0 });
    const before = scrollTop;
    controller.observe({ sceneId: "s", targetScrollTop: 48, currentScrollTop: scrollTop, lineHeight: LINE, linesPerMinute: 14, viewportHeight: 600, nowMs: 3100 });
    const run = runFrames(controller, { fromMs: 3100, toMs: 5000, scrollTop });
    scrollTop = run.scrollTop;
    assert.equal(run.deltas.every((delta) => delta >= 0), true);
    assert.equal(scrollTop >= before, true);
  }

  // Reader above the anchor line: no motion (continuous equivalent of the old center-wait gate).
  {
    const controller = createNarrationFollowScrollController();
    controller.observe({ sceneId: "s", targetScrollTop: 0, currentScrollTop: 200, lineHeight: LINE, linesPerMinute: 14, viewportHeight: 600, nowMs: 0 });
    const run = runFrames(controller, { fromMs: 0, toMs: 1500, scrollTop: 200 });
    assert.equal(run.scrollTop, 200);
  }

  // Narrator pauses: drift is bounded by the lead (1 line linear + 0.5 line soft) and motion comes to rest.
  {
    const controller = createNarrationFollowScrollController();
    controller.observe({ sceneId: "s", targetScrollTop: 240, currentScrollTop: 240, lineHeight: LINE, linesPerMinute: 30, viewportHeight: 600, nowMs: 0 });
    const run = runFrames(controller, { fromMs: 0, toMs: 12_000, scrollTop: 240 });
    assert.equal(run.scrollTop <= 240 + LINE * 1.5 + 0.01, true, `lead capped: ${run.scrollTop}`);
    const final = controller.step({ currentScrollTop: run.scrollTop, nowMs: 12_100 });
    assert.equal(final.active, false);
  }

  // Manual scroll: the controller adopts the author's position and holds instead of fighting it.
  {
    const controller = createNarrationFollowScrollController({ manualHoldMs: 4000 });
    controller.observe({ sceneId: "s", targetScrollTop: 480, currentScrollTop: 0, lineHeight: LINE, linesPerMinute: 14, viewportHeight: 600, nowMs: 0 });
    const run = runFrames(controller, { fromMs: 0, toMs: 500, scrollTop: 0 });
    const authorTop = Math.max(0, run.scrollTop - 150);
    const held = controller.step({ currentScrollTop: authorTop, nowMs: 520 });
    assert.equal(held.reason, "manual-hold");
    assert.equal(held.scrollTop, null);
    const stillHeld = controller.step({ currentScrollTop: authorTop, nowMs: 3000 });
    assert.equal(stillHeld.scrollTop, null);
    const resumed = runFrames(controller, { fromMs: 4600, toMs: 6000, scrollTop: authorTop });
    assert.equal(resumed.scrollTop > authorTop, true);
  }

  // Far jump (scene jump / recovery): snap near the target instead of animating through pages of text.
  {
    const controller = createNarrationFollowScrollController();
    controller.observe({ sceneId: "s", targetScrollTop: 5000, currentScrollTop: 0, lineHeight: LINE, linesPerMinute: 14, viewportHeight: 600, nowMs: 0 });
    const first = controller.step({ currentScrollTop: 0, nowMs: 0 });
    assert.equal(first.reason, "snap");
    assert.equal(Math.abs(first.scrollTop - (5000 - LINE)) < 1, true);
  }

  // Scene change resets runtime state.
  {
    const controller = createNarrationFollowScrollController();
    controller.observe({ sceneId: "a", targetScrollTop: 300, currentScrollTop: 0, lineHeight: LINE, linesPerMinute: 14, viewportHeight: 600, nowMs: 0 });
    controller.observe({ sceneId: "b", targetScrollTop: 0, currentScrollTop: 0, lineHeight: LINE, linesPerMinute: 14, viewportHeight: 600, nowMs: 10 });
    assert.equal(controller.getSnapshot().sceneId, "b");
    assert.equal(controller.getSnapshot().evidenceTop, 0);
  }
}
