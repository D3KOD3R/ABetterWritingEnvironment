import { createCaptureLifecycle } from "./capture-lifecycle.js";
import { createSegmentRouter } from "./segment-router.js";
import { createLocalVad } from "./webrtc-vad.js";

// One production coordinator. UI/workbench only observe it; providers receive rebased segment audio.
export async function startListeningSession({ destination, silenceSeconds = 5, deviceId, channel, retentionPolicy = "ram-only", request, captureFactory, save, saveText, insert, changed = () => {}, log = () => {}, onLevel = () => {}, vadFactory = createLocalVad, now = () => performance.now(), timers = globalThis }) {
  let lifecycle, router, capture, captureReady, vad, owner, interval, releasing, draining, error = "", resources = {}, releasedAt = null, releaseRequestedAt = null;
  let finished = false, source = "production observation", transportMs = 0, transportCalls = 0;
  const textTiming = { firstVisibleAt: null, firstFinalAt: null, lastFinalAt: null };
  let engineResources;
  let textSegment = ""; const observedFinals = new Set();
  const snapshot = () => ({ source, engineResources, lifecycle: lifecycle?.snapshot(), router: router?.snapshot(), resources: capture?.resources?.() || resources, vad: vad?.snapshot(), error, releaseRequestedAt, releasedAt, releaseLatencyMs: releasedAt === null ? null : releasedAt - releaseRequestedAt, transportMs, transportCalls, textTiming: { ...textTiming }, memoryMeasurement: "PCM ring/queue and WASM allocation; process RAM unavailable here" });
  let observedAt = -Infinity;
  // Copy bounded traces only at observer cadence, never for every PCM frame.
  const update = (force = false) => { const time = now(); if (force === true || time - observedAt >= 100) { observedAt = time; changed(snapshot()); } };
  async function releaseHardware() {
    if (releasing) return releasing;
    releaseRequestedAt = now(); timers.clearInterval(interval);
    releasing = (async () => {
      // Permission can resolve after cancellation; release must include the late-acquired stream.
      await captureReady?.catch(() => null);
      await capture?.stop();
      vad?.dispose(); releasedAt = now(); update(true);
      log("dictation.microphone.released", { resources, releaseLatencyMs: releasedAt - releaseRequestedAt });
    })();
    return releasing;
  }
  function fault(cause) {
    error ||= String(cause.message || cause);
    lifecycle?.disarm("recovery-required");
    void releaseHardware().catch(e => { error = e.message; update(true); }); update(true);
  }
  async function drain() {
    if (draining) return draining;
    draining = (async () => {
      await releaseHardware();
      await router.drain();
      await request("disarm", { ownerId: owner.ownerId });
      finished = true; update(true);
    })().finally(() => { draining = null; });
    return draining;
  }
  try {
    vad = await vadFactory();
    owner = await request("arm", { ...destination, kind: "dictation", retentionPolicy });
    router = createSegmentRouter({
      open: meta => request("start", { ...destination, ownerId: owner.ownerId, segmentId: meta.id, retentionPolicy: owner.retentionPolicy || retentionPolicy }),
      async send(session, frame) {
        let binary = ""; for (const byte of new Uint8Array(frame.pcm.buffer, frame.pcm.byteOffset, frame.pcm.byteLength)) binary += String.fromCharCode(byte);
        const start = now();
        const result = await request("audio", { ...frame, pcm: undefined, ...session, sampleRate: 16000, pcm16Base64: btoa(binary) });
        transportMs += now() - start; transportCalls++; engineResources = result.resources; return result;
      },
      finalize: session => request("stop", { sessionId: session.sessionId, errorMessage: error }),
      insert(events, meta) {
        insert(events, meta);
        if (textSegment !== meta.id) { observedFinals.clear(); textSegment = meta.id; }
        if (events?.some(e => e.text)) textTiming.firstVisibleAt ??= now();
        for (const event of events || []) if (event.status === "final" && event.text && !observedFinals.has(event.utteranceId)) {
          observedFinals.add(event.utteranceId); textTiming.firstFinalAt ??= now(); textTiming.lastFinalAt = now();
        }
      }, save, saveText,
      acknowledge: record => request("acknowledge", { sessionId: record.id }),
      changed: update, failed: fault,
    });
    lifecycle = createCaptureLifecycle({ epoch: owner.captureEpoch, destination, silenceSeconds, now, emit(event) {
      if (["segment-start", "audio", "segment-close"].includes(event.type)) router.accept(event);
      if (event.type !== "audio") log(`dictation.${event.type}`, { epoch: event.epoch, at: event.at, sample: event.sample, reason: event.reason, segment: event.segment && { id: event.segment.id, startSample: event.segment.startSample, endSample: event.segment.endSample, confirmationSample: event.segment.confirmationSample, preRollSamples: event.segment.preRollSamples } });
      if (event.type === "disarm") queueMicrotask(() => { void drain().catch(fault); });
      if (lifecycle) update(event.type !== "audio");
    } });
    update(true);
    captureReady = Promise.resolve().then(() => captureFactory({ deviceId, channel, onLevel, onResources(value) { resources = value; update(true); }, onFailure: fault,
      onFrame(frame) {
        if (!lifecycle.isArmed()) return;
        try { lifecycle.feed(frame, frame.pcm.length === 320 ? vad.classify(frame.pcm) : { speech: false, classifier: "partial-drain-frame" }); }
        catch (cause) { fault(cause); }
      },
    })).then(value => { capture = value; return value; });
    await captureReady;
    if (!lifecycle.isArmed()) await capture.stop();
    else interval = timers.setInterval(() => { try { lifecycle.tick(); update(); } catch (cause) { fault(cause); } }, 100);
    update(true);
    return {
      snapshot,
      fail: fault,
      isFinished: () => finished,
      async stop() { await releaseHardware(); lifecycle.disarm("explicit-stop"); await drain(); },
      async retry() { await releaseHardware(); await router.retry(); error = ""; await drain(); },
      relocate(next) {
        if (error || releasing || !lifecycle.isArmed()) throw new Error("Dictation is stopping or requires recovery; the insertion anchor was not moved.");
        lifecycle.relocate(next); update(true);
      },
      checkDeadline() { lifecycle.tick(); },
    };
  } catch (cause) {
    lifecycle?.disarm("startup-failed"); await releaseHardware();
    if (owner && !router?.snapshot().queueSegments) await request("disarm", { ownerId: owner.ownerId }).catch(() => {});
    throw cause;
  }
}
