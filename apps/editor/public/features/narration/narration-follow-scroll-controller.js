// Intent: move the narration-follow viewport continuously, like a teleprompter, instead of in timed steps.
//
// The previous step planner (narration-viewport-tracker-service.js) applied one discrete scroll every 120 ms
// with a minimum step of 0.75 line, so recognition bursts were rendered as visible jumps. This controller
// separates *evidence* (where recognition says the narrator is) from *motion* (where the viewport is drawn):
//
// - observe() records the latest evidence target and the measured reading velocity.
// - step() is called once per animation frame and integrates a low-pass-filtered velocity, so the
//   viewport accelerates and decelerates smoothly however irregularly evidence arrives.
// - Between evidence updates the target drifts forward at the reading velocity, bounded by a small lead,
//   so bursty or late recognition does not leave the viewport parked and then lurching.
// - Reading velocity is measured from the evidence itself (pixels advanced per second on screen). The
//   words-per-minute estimate is only a prior: converting it to lines needs a words-per-line model that
//   disagreed with real wrapping by ~45% in smoke runs, which made drift outrun the narrator and then stall.
//
// The controller is pure (no DOM, no timers) so pacing can be verified deterministically in tests and in a
// replay harness. All state is runtime-only; nothing here becomes durable project data.

const DEFAULT_MAX_LEAD_LINES = 1;
// Beyond the linear lead, drift eases asymptotically into this much extra room instead of stopping dead, so a
// line that takes a little longer than average slows the page rather than parking it.
const DEFAULT_LEAD_SOFT_LINES = 0.5;
const DEFAULT_VELOCITY_WINDOW_MS = 15000;
const MIN_MEASURED_ADVANCES = 3;
const MIN_MEASURED_SPAN_MS = 2500;
// An advance this large is a jump (recovery, skip), not reading pace; it restarts velocity measurement.
const VELOCITY_RESET_JUMP_LINES = 4;
const DEFAULT_CATCH_UP_SECONDS = 1.1;
const DEFAULT_VELOCITY_SMOOTHING_SECONDS = 0.35;
const DEFAULT_EVIDENCE_STALE_MS = 2200;
const DEFAULT_MANUAL_HOLD_MS = 4000;
const DEFAULT_MANUAL_SCROLL_TOLERANCE_PX = 3;
const DEFAULT_MAX_LINES_PER_SECOND = 40;
const DEFAULT_SNAP_VIEWPORTS = 2;
const SETTLE_VELOCITY_PX_PER_SECOND = 0.5;
const SETTLE_DISTANCE_PX = 0.5;
// Intent: a frame gap above this (tab hidden, debugger pause) is treated as one ordinary frame so the
// viewport never leaps after the browser resumes rendering.
const MAX_FRAME_SECONDS = 0.1;

function finiteOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function shouldEmitDebugLog(logger) {
  return logger
    && typeof logger.debug === "function"
    && (typeof logger.isEnabled !== "function" || logger.isEnabled());
}

export function createNarrationFollowScrollController({
  maxLeadLines = DEFAULT_MAX_LEAD_LINES,
  leadSoftLines = DEFAULT_LEAD_SOFT_LINES,
  velocityWindowMs = DEFAULT_VELOCITY_WINDOW_MS,
  catchUpSeconds = DEFAULT_CATCH_UP_SECONDS,
  velocitySmoothingSeconds = DEFAULT_VELOCITY_SMOOTHING_SECONDS,
  evidenceStaleMs = DEFAULT_EVIDENCE_STALE_MS,
  manualHoldMs = DEFAULT_MANUAL_HOLD_MS,
  manualScrollTolerancePx = DEFAULT_MANUAL_SCROLL_TOLERANCE_PX,
  maxLinesPerSecond = DEFAULT_MAX_LINES_PER_SECOND,
  snapViewports = DEFAULT_SNAP_VIEWPORTS,
  logger = null,
} = {}) {
  let state = null;

  function reset() {
    state = null;
  }

  function createState(sceneId, currentScrollTop, nowMs) {
    return {
      sceneId,
      // Float position owned by the controller. Browsers round scrollTop, so reading it back each frame
      // would quantize sub-pixel motion into visible stutter at slow reading rates.
      position: currentScrollTop,
      lastAppliedScrollTop: currentScrollTop,
      velocity: 0,
      evidenceTop: null,
      evidenceAtMs: nowMs,
      evidenceChangedAtMs: nowMs,
      driftCarryRaw: 0,
      readingVelocity: 0,
      priorVelocity: 0,
      measuredVelocity: null,
      advances: [],
      lineHeight: 1,
      maxScrollTop: Number.POSITIVE_INFINITY,
      viewportHeight: 0,
      lastFrameAtMs: null,
      manualHoldUntilMs: 0,
    };
  }

  // Intent: record where recognition places the narrator, without moving the viewport.
  function observe({
    sceneId = "",
    targetScrollTop = 0,
    currentScrollTop = 0,
    lineHeight = 1,
    linesPerMinute = 0,
    maxScrollTop = Number.POSITIVE_INFINITY,
    viewportHeight = 0,
    nowMs = Date.now(),
  } = {}) {
    const safeSceneId = typeof sceneId === "string" ? sceneId : "";
    const safeNowMs = finiteOr(nowMs, Date.now());
    const safeCurrentTop = Math.max(0, finiteOr(currentScrollTop, 0));
    if (!state || state.sceneId !== safeSceneId) {
      state = createState(safeSceneId, safeCurrentTop, safeNowMs);
    }

    state.lineHeight = Math.max(1, finiteOr(lineHeight, 1));
    state.maxScrollTop = Math.max(0, finiteOr(maxScrollTop, Number.POSITIVE_INFINITY));
    state.viewportHeight = Math.max(0, finiteOr(viewportHeight, 0));
    state.priorVelocity = Math.max(0, finiteOr(linesPerMinute, 0)) / 60 * state.lineHeight;

    const nextEvidenceTop = clamp(Math.max(0, finiteOr(targetScrollTop, 0)), 0, state.maxScrollTop);
    // Forward-only evidence: a re-read or a weaker backward match must not pull the page back up.
    // Recovery to an earlier passage is a separate, explicit re-anchor decision (NF-D tickets, WP5).
    if (state.evidenceTop == null || nextEvidenceTop > state.evidenceTop) {
      // Keep the target continuous across the advance: if drift had already carried the target past the new
      // evidence line, continue from there rather than restarting behind the viewport (which held the page).
      const desiredBeforeAdvance = resolveDesiredTop(safeNowMs);
      state.driftCarryRaw = desiredBeforeAdvance == null
        ? 0
        : toRawDrift(Math.max(0, desiredBeforeAdvance - nextEvidenceTop));
      recordAdvance(state.evidenceTop, nextEvidenceTop, safeNowMs);
      state.evidenceTop = nextEvidenceTop;
      // Drift is measured from the last *advance*, not the last event: recognition repeats the same visual
      // line many times before the matched word wraps, and restarting drift on each repeat would recreate
      // the old one-line-at-a-time stepping.
      state.evidenceChangedAtMs = safeNowMs;
    }
    state.evidenceAtMs = safeNowMs;
    state.readingVelocity = state.measuredVelocity ?? state.priorVelocity;
    return getSnapshot();
  }

  // Intent: measure on-screen reading velocity from evidence advances (model-free: no words-per-line guess).
  function recordAdvance(previousTop, nextTop, nowMs) {
    const jump = previousTop == null ? 0 : nextTop - previousTop;
    if (previousTop == null || jump > state.lineHeight * VELOCITY_RESET_JUMP_LINES) {
      state.advances = [];
      state.measuredVelocity = null;
    }
    state.advances.push({ atMs: nowMs, top: nextTop });
    const windowStartMs = nowMs - Math.max(MIN_MEASURED_SPAN_MS, finiteOr(velocityWindowMs, DEFAULT_VELOCITY_WINDOW_MS));
    while (state.advances.length > MIN_MEASURED_ADVANCES && state.advances[0].atMs < windowStartMs) {
      state.advances.shift();
    }
    const first = state.advances[0];
    const last = state.advances.at(-1);
    const spanMs = last.atMs - first.atMs;
    if (state.advances.length >= MIN_MEASURED_ADVANCES && spanMs >= MIN_MEASURED_SPAN_MS) {
      const measured = (last.top - first.top) / (spanMs / 1000);
      // Bound to a plausible narration range (2-60 lines/min) so one odd burst cannot run the page away.
      state.measuredVelocity = clamp(measured, state.lineHeight * 2 / 60, state.lineHeight * 60 / 60);
    }
  }

  function resolveLeads() {
    return {
      linearLead: Math.max(0, finiteOr(maxLeadLines, DEFAULT_MAX_LEAD_LINES)) * state.lineHeight,
      softLead: Math.max(0, finiteOr(leadSoftLines, DEFAULT_LEAD_SOFT_LINES)) * state.lineHeight,
    };
  }

  // Linear up to the lead, then an exponential approach to lead + soft room. The slope is continuous at the
  // join, so the page decelerates smoothly when evidence is late instead of stopping abruptly.
  function shapeDrift(rawDrift) {
    const { linearLead, softLead } = resolveLeads();
    if (rawDrift <= linearLead || softLead <= 0) {
      return Math.min(rawDrift, linearLead);
    }
    return linearLead + softLead * (1 - Math.exp(-(rawDrift - linearLead) / softLead));
  }

  // Inverse of shapeDrift, so a carried-over lead resumes at the same point on the easing curve.
  function toRawDrift(shapedDrift) {
    const { linearLead, softLead } = resolveLeads();
    if (shapedDrift <= linearLead || softLead <= 0) {
      return Math.min(shapedDrift, linearLead);
    }
    const remaining = 1 - (shapedDrift - linearLead) / softLead;
    return linearLead - softLead * Math.log(Math.max(1e-6, remaining));
  }

  // Intent: the forward-drifting target the viewport is steering toward at this instant.
  function resolveDesiredTop(nowMs) {
    if (state.evidenceTop == null) {
      return null;
    }

    // Drift only while evidence is fresh: when recognition goes quiet (the narrator pauses), drift stops
    // accumulating and motion eases to rest instead of scrolling past text that has not been read.
    const driftEndMs = Math.min(nowMs, state.evidenceAtMs + evidenceStaleMs);
    const driftSeconds = Math.max(0, driftEndMs - state.evidenceChangedAtMs) / 1000;
    const drift = shapeDrift(state.driftCarryRaw + state.readingVelocity * driftSeconds);
    return clamp(state.evidenceTop + drift, 0, state.maxScrollTop);
  }

  // Intent: advance one animation frame; returns the scrollTop to apply (or null when nothing should move).
  function step({ currentScrollTop = 0, nowMs = Date.now() } = {}) {
    if (!state) {
      return { scrollTop: null, active: false, reason: "idle" };
    }

    const safeNowMs = finiteOr(nowMs, Date.now());
    const safeCurrentTop = Math.max(0, finiteOr(currentScrollTop, 0));
    const frameSeconds = state.lastFrameAtMs == null
      ? 1 / 60
      : clamp((safeNowMs - state.lastFrameAtMs) / 1000, 0, MAX_FRAME_SECONDS);
    state.lastFrameAtMs = safeNowMs;

    // Manual-scroll override: if scrollTop moved by something other than this controller (the author
    // scrolled, or a rerender restored a different offset), adopt it and stop steering for a while
    // instead of fighting the author's hand.
    if (Math.abs(safeCurrentTop - state.lastAppliedScrollTop) > manualScrollTolerancePx) {
      state.position = safeCurrentTop;
      state.lastAppliedScrollTop = safeCurrentTop;
      state.velocity = 0;
      state.manualHoldUntilMs = safeNowMs + Math.max(0, finiteOr(manualHoldMs, DEFAULT_MANUAL_HOLD_MS));
      emitDebug("narration-follow.scroll-manual-hold", "Paused narration follow scrolling after an external scroll.", {
        currentScrollTop: safeCurrentTop,
        holdUntilMs: state.manualHoldUntilMs,
      });
      return { scrollTop: null, active: true, reason: "manual-hold" };
    }

    if (safeNowMs < state.manualHoldUntilMs) {
      return { scrollTop: null, active: true, reason: "manual-hold" };
    }

    const desiredTop = resolveDesiredTop(safeNowMs);
    if (desiredTop == null) {
      return { scrollTop: null, active: false, reason: "no-evidence" };
    }

    const error = desiredTop - state.position;
    const viewportSpan = Math.max(state.lineHeight * 4, state.viewportHeight);
    // Far jumps (scene jump, recovery after lost place) are not animated across pages of text: land one
    // line short and let the ordinary smooth motion finish the approach.
    if (error > viewportSpan * Math.max(1, finiteOr(snapViewports, DEFAULT_SNAP_VIEWPORTS))) {
      state.position = desiredTop - state.lineHeight;
      state.velocity = state.readingVelocity;
      return applyPosition("snap", desiredTop);
    }

    const evidenceFresh = safeNowMs - state.evidenceAtMs < evidenceStaleMs;
    // Target velocity = reading pace (while the narrator is moving) + proportional catch-up on the gap.
    // A reader above the anchor line produces a negative error, which holds the viewport still: this
    // replaces the old discrete "center-wait" gate with the same behaviour expressed continuously.
    const maxVelocity = Math.max(1, finiteOr(maxLinesPerSecond, DEFAULT_MAX_LINES_PER_SECOND)) * state.lineHeight;
    const targetVelocity = error <= 0
      ? 0
      : clamp(
        (evidenceFresh ? state.readingVelocity : 0) + error / Math.max(0.1, finiteOr(catchUpSeconds, DEFAULT_CATCH_UP_SECONDS)),
        0,
        maxVelocity,
      );
    const smoothing = 1 - Math.exp(-frameSeconds / Math.max(0.01, finiteOr(velocitySmoothingSeconds, DEFAULT_VELOCITY_SMOOTHING_SECONDS)));
    state.velocity += (targetVelocity - state.velocity) * smoothing;
    if (state.velocity < 0) {
      state.velocity = 0;
    }

    let nextPosition = state.position + state.velocity * frameSeconds;
    // Never overshoot the desired point; overshoot would need a backward correction, which reads as jitter.
    if (error > 0 && nextPosition > desiredTop) {
      nextPosition = desiredTop;
    } else if (error <= 0) {
      nextPosition = state.position;
    }
    nextPosition = clamp(nextPosition, 0, state.maxScrollTop);

    const settled = state.velocity < SETTLE_VELOCITY_PX_PER_SECOND
      && Math.abs(desiredTop - nextPosition) < SETTLE_DISTANCE_PX
      && !evidenceFresh;
    const holding = error <= 0 && state.velocity < SETTLE_VELOCITY_PX_PER_SECOND;
    if (Math.abs(nextPosition - state.position) < 0.01) {
      state.position = nextPosition;
      return {
        scrollTop: null,
        // While evidence is fresh the target keeps drifting, so the frame loop must stay alive.
        active: !settled && !(holding && !evidenceFresh),
        reason: holding ? "holding" : "settled",
      };
    }

    state.position = nextPosition;
    return applyPosition("glide", desiredTop);
  }

  function applyPosition(reason, desiredTop) {
    // Report the value the caller should write; remember it so the next frame can tell our own scroll
    // from the author's.
    state.lastAppliedScrollTop = state.position;
    return {
      scrollTop: state.position,
      active: true,
      reason,
      desiredTop,
      velocity: state.velocity,
    };
  }

  // Intent: the caller writes scrollTop and the browser may round it; record what was actually applied.
  function confirmApplied(appliedScrollTop) {
    if (!state) {
      return;
    }
    const applied = finiteOr(appliedScrollTop, state.lastAppliedScrollTop);
    // Keep the float position unless the browser clamped it materially (end of document, layout change).
    if (Math.abs(applied - state.position) > manualScrollTolerancePx) {
      state.position = applied;
    }
    state.lastAppliedScrollTop = applied;
  }

  function getSnapshot() {
    if (!state) {
      return null;
    }
    return {
      sceneId: state.sceneId,
      position: state.position,
      velocity: state.velocity,
      evidenceTop: state.evidenceTop,
      readingVelocity: state.readingVelocity,
      measuredVelocity: state.measuredVelocity,
      priorVelocity: state.priorVelocity,
      manualHoldUntilMs: state.manualHoldUntilMs,
    };
  }

  function emitDebug(event, message, context) {
    if (!shouldEmitDebugLog(logger)) {
      return;
    }
    logger.debug("viewport", event, message, { sceneId: state?.sceneId ?? "", ...context });
  }

  return {
    observe,
    step,
    confirmApplied,
    reset,
    getSnapshot,
  };
}
