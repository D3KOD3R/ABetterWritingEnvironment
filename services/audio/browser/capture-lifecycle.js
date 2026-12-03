export const CAPTURE_RATE = 16000;
export const SHUTDOWN_MS = 300000;
export const PRE_ROLL_SAMPLES = 8000;
export const SEGMENT_MAX_SAMPLES = 230 * CAPTURE_RATE;
export const SPEECH_CONFIRM_FRAMES = 8;

// Fixed PCM allocation: idle listening overwrites old samples and never owns a recording file.
export function createPcmRing(capacity = PRE_ROLL_SAMPLES) {
  const data = new Int16Array(capacity);
  let end = 0, size = 0, highWater = 0;
  return {
    append(pcm, start) {
      if (start !== end) throw new Error("Capture sample clock discontinuity.");
      for (let i = 0; i < pcm.length; i++) data[(end + i) % capacity] = pcm[i];
      end += pcm.length; size = Math.min(capacity, size + pcm.length); highWater = Math.max(highWater, size);
    },
    snapshot(minimum = 0) {
      const start = Math.max(end - size, minimum), pcm = new Int16Array(end - start);
      for (let i = 0; i < pcm.length; i++) pcm[i] = data[(start + i) % capacity];
      return { pcm, startSample: start, endSample: end };
    },
    clear() { data.fill(0); size = 0; },
    metrics: () => ({ capacitySamples: capacity, bytes: data.byteLength, occupancySamples: size, highWaterSamples: highWater, oldestSample: end - size, newestSample: end }),
  };
}

// One authoritative monotonic deadline; finalization jobs cannot reset it or own the microphone.
export function createCaptureLifecycle({ epoch, destination, silenceSeconds = 5, now = () => performance.now(), emit = () => {}, maxSegmentSamples = SEGMENT_MAX_SAMPLES } = {}) {
  if (!Number.isInteger(silenceSeconds) || silenceSeconds < 1 || silenceSeconds > 60) throw new Error("Speech silence timeout must be 1–60 seconds.");
  const ring = createPcmRing();
  const armedAt = now();
  let armed = true, lastSpeech = armedAt, lastNow = armedAt, lastEnd = 0, lastClosedEnd = 0, sourceRate = 0;
  let segment = null, number = 0, speechRun = 0, onset = 0, candidateAt = 0, lastSpeechSample = 0, lastDecision = null, continueAtBoundary = false;
  const events = [], decisions = []; let traceDropped = 0, decisionAt = -Infinity;
  function transition(type, detail = {}) {
    const event = { type, epoch, at: lastNow, sample: lastEnd, ...detail };
    if (events.length === 256) { events.shift(); traceDropped++; }
    events.push(event); emit(event);
  }
  function close(reason) {
    if (!segment) return;
    const closing = { ...segment, endSample: lastEnd, reason, lastSpeechAt: lastSpeech, lastSpeechSample, closedAt: lastNow };
    segment = null; lastClosedEnd = lastEnd;
    transition("segment-close", { segment: closing });
  }
  function release(reason) {
    if (!armed) return;
    armed = false; close(reason); ring.clear();
    transition("disarm", { reason });
  }
  function clock(time) {
    if (!Number.isFinite(time) || time < lastNow) throw new Error("Non-monotonic capture clock.");
    lastNow = time;
  }
  function tick(time = now()) {
    clock(time);
    if (!armed) return;
    if (lastNow - lastSpeech >= SHUTDOWN_MS) { release("speech-inactivity-300s"); return; }
    // Speech beginning at 4.9 s gets one bounded confirmation window. Noise never resets either timer.
    const confirming = speechRun > 0 && speechRun < SPEECH_CONFIRM_FRAMES && lastNow - candidateAt < SPEECH_CONFIRM_FRAMES * 20;
    if (segment && lastNow - lastSpeech >= silenceSeconds * 1000 && !confirming) close("speech-silence");
  }
  function begin(start, confirmationSample, estimatedOnsetSample) {
    segment = { id: `${epoch}:${++number}`, epoch, destination: { ...destination }, startSample: start, sourceStartSample: Math.ceil(start * sourceRate / CAPTURE_RATE), sourceSampleRate: sourceRate, confirmationSample, estimatedOnsetSample, silenceSeconds, preRollSamples: confirmationSample === undefined ? 0 : confirmationSample - start };
    transition("segment-start", { segment: { ...segment } });
  }
  function audio(frame) {
    emit({ type: "audio", epoch, segmentId: segment.id, frame });
  }
  transition("arm", { silenceSeconds, shutdownMs: SHUTDOWN_MS, preRollSamples: PRE_ROLL_SAMPLES, confirmationFrames: SPEECH_CONFIRM_FRAMES });
  return {
    isArmed: () => armed,
    feed(frame, decision, time = now()) {
      if (!armed) return;
      clock(time);
      if (time - lastSpeech >= SHUTDOWN_MS) { release("speech-inactivity-300s"); return; }
      if (frame.startSample !== lastEnd || frame.endSample !== frame.startSample + frame.pcm.length || (sourceRate && frame.sourceSampleRate !== sourceRate)) throw new Error("Capture epoch audio is discontinuous.");
      sourceRate = frame.sourceSampleRate;
      ring.append(frame.pcm, frame.startSample);
      // The next frame's speech decision belongs to the successor, not the closed file.
      // A rollover is an exact file boundary; it supplies no new onset/confirmation observation.
      if (segment && frame.endSample - segment.startSample > maxSegmentSamples) { close("sample-cap-rollover"); begin(frame.startSample); }
      // A cursor cut during confirmed speech continues at the very next accepted frame.
      // No new VAD debounce/pre-roll may duplicate or omit samples across this boundary.
      if (continueAtBoundary) { begin(frame.startSample); continueAtBoundary = false; }
      if (decision.speech) { if (!speechRun) { onset = frame.startSample; candidateAt = time; } speechRun++; } else speechRun = 0;
      const validSpeech = speechRun >= SPEECH_CONFIRM_FRAMES;
      if (validSpeech) { lastSpeech = time; lastSpeechSample = frame.endSample; }
      lastDecision = { ...decision, validSpeech, sample: frame.endSample, at: time };
      if (time - decisionAt >= 200) { if (decisions.length === 300) { decisions.shift(); traceDropped++; } decisions.push(lastDecision); decisionAt = time; }
      lastEnd = frame.endSample;
      if (!segment && validSpeech) {
        const pre = ring.snapshot(lastClosedEnd);
        begin(pre.startSample, frame.endSample, onset);
        audio({ ...pre, sourceSampleRate: sourceRate, sourceStartSample: Math.ceil(pre.startSample * sourceRate / CAPTURE_RATE), sourceEndSample: frame.sourceEndSample });
      } else if (segment) audio(frame);
      tick(time);
    },
    tick,
    relocate(next) {
      clock(now());
      if (!armed) throw new Error("Microphone is no longer listening.");
      if (["projectId", "sceneId", "activeProjectRoot"].some(key => next[key] !== destination?.[key]) || !Number.isInteger(next.anchorId) || next.anchorId <= (destination?.anchorId ?? 0)) throw new Error("Invalid dictation destination transition.");
      // A still-unconfirmed speech onset belongs to the old cursor too. Seal its
      // bounded pre-roll rather than redirecting or dropping it when the click arrives.
      if (!segment && speechRun > 0) {
        const pre = ring.snapshot(lastClosedEnd);
        if (pre.pcm.length) { begin(pre.startSample); audio({ ...pre, sourceSampleRate: sourceRate, sourceStartSample: Math.ceil(pre.startSample * sourceRate / CAPTURE_RATE), sourceEndSample: Math.ceil(pre.endSample * sourceRate / CAPTURE_RATE) }); }
      }
      continueAtBoundary = Boolean(segment) || continueAtBoundary;
      close("insertion-anchor-change");
      destination = { ...next };
      // Idle ring history is scoped to the preceding destination. Preserve the clock,
      // but never borrow its pre-roll for a newly clicked anchor.
      lastClosedEnd = lastEnd; ring.clear();
      transition("anchor-change", { destination: { ...destination } });
    },
    disarm(reason = "explicit-stop") { clock(now()); release(reason); },
    snapshot: () => ({ armed, phase: !armed ? "off" : segment ? "recording" : "listening", epoch, destination, segment: segment && { ...segment }, armedAt, lastSpeech, lastSpeechSample, now: lastNow, inactivityMs: lastNow - lastSpeech, shutdownMs: SHUTDOWN_MS, silenceSeconds, confirmationFrames: SPEECH_CONFIRM_FRAMES, lastSample: lastEnd, ring: ring.metrics(), vad: lastDecision, events: [...events], decisions: [...decisions], traceDropped }),
  };
}
