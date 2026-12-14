// Single backend lease, bounded successor PCM, and ordered publication. Retry resumes stages, not speech input.
export function createSegmentRouter({ open, send, finalize, insert, save, saveText = async () => {}, acknowledge, changed = () => {}, failed = () => {}, maxQueuedSamples = 20 * 16000, maxSegments = 3 }) {
  const queue = [], completed = [];
  let pumping, error = null, queuedSamples = 0, highWater = 0, acceptedSamples = 0, processedSamples = 0;
  const snapshot = () => ({ queueSegments: queue.length, queuedSamples, queuedBytes: queuedSamples * 2, highWaterSamples: highWater, maxQueuedSamples, maxSegments, acceptedSamples, processedSamples, processing: Boolean(pumping), error: error?.message || "", stages: queue.map(s => ({ id: s.meta.id, stage: s.stage, closed: s.closed, samples: s.localEnd })), completed: [...completed] });
  const update = () => changed(snapshot());
  function fault(cause) { if (!error) { error = cause; queueMicrotask(() => failed(cause)); } update(); }
  async function deliver(item) {
    // Keep bounded final events across insertion/save failures. Audio acknowledged by
    // transport is released independently; retry reuses native insertion deduplication.
    insert(item.pendingEvents, item.meta);
    const finals = item.pendingEvents.filter(e => e.status === "final").map(e => `${e.sessionId}:${e.utteranceId}`);
    item.finalKeys ||= new Set();
    if (finals.some(key => !item.finalKeys.has(key))) {
      await saveText(item.meta);
      finals.forEach(key => item.finalKeys.add(key));
    }
    item.pendingEvents = null;
  }
  async function pump() {
    if (pumping || error) return pumping;
    pumping = (async () => {
      while (queue.length && !error) {
        const item = queue[0];
        if (!item.session) { item.stage = "starting"; update(); item.session = await open(item.meta); item.stage = "recording"; }
        if (item.pendingEvents) await deliver(item);
        while (item.frames.length && !error) {
          const available = item.frames.reduce((n, f) => n + f.pcm.length, 0);
          if (available < 4000 && !item.closed) break;
          if (!item.batch) {
            let length = 0, count = 0;
            while (count < item.frames.length && length + item.frames[count].pcm.length <= 16000) { length += item.frames[count++].pcm.length; }
            const first = item.frames[0], last = item.frames[count - 1], pcm = new Int16Array(length);
            let offset = 0; for (const frame of item.frames.slice(0, count)) { pcm.set(frame.pcm, offset); offset += frame.pcm.length; }
            item.batch = { count, frame: { ...first, pcm, sequence: item.sentSequence || 0, endSample: last.endSample, sourceEndSample: last.sourceEndSample } };
          }
          // Keep a frame until acknowledged; a transport error must not silently discard accepted PCM.
          const { frame, count } = item.batch;
          const result = await send(item.session, frame);
          item.frames.splice(0, count); item.batch = null; item.sentSequence = frame.sequence + 1;
          queuedSamples -= frame.pcm.length; processedSamples += frame.pcm.length;
          item.pendingEvents = result.events || [];
          await deliver(item);
          if (result.inferenceError && !item.inferenceErrorSeen) { item.inferenceErrorSeen = true; fault(new Error(result.inferenceError)); }
          update();
        }
        if (error) break;
        if (!item.closed) break;
        if (!item.result) {
          item.stage = "finalizing"; update(); const started = performance.now(); item.result = await finalize(item.session, item.meta); item.finalizationMs = performance.now() - started;
          item.record = item.result.kind === "text-only" ? item.result.text : item.result.record;
          if (!item.record) throw new Error("Missing typed dictation completion.");
        }
        if (!item.inserted) {
          item.pendingEvents = item.record.events || [];
          await deliver(item); item.inserted = true;
        }
        if (!item.saved) { item.stage = "saving"; update(); await save(item.record, item.meta, item.result.kind || "retained-audio"); item.saved = true; }
        item.stage = "acknowledging"; update(); await acknowledge(item.record);
        completed.push({ ...item.meta, kind: item.result.kind || "retained-audio", finalizationMs: item.finalizationMs, resources: item.result.resources, message: item.result.message || "", id: item.record.id, segmentId: item.meta.id, sampleCount: item.record.sampleCount, recording: item.record.recording, saved: true });
        if (completed.length > 32) completed.shift();
        queue.shift(); update();
      }
    })().catch(fault).finally(() => {
      pumping = null; update();
      // Close/audio can arrive after the loop returns but before this promise settles.
      // Recheck runnable work so a final short batch cannot wait forever for another speech event.
      const next = queue[0];
      if (!error && next && (!next.session || next.closed || next.frames.reduce((n,f) => n+f.pcm.length,0) >= 4000)) queueMicrotask(() => { void pump(); });
    });
    return pumping;
  }
  return {
    accept(event) {
      if (event.type === "segment-start") {
        queue.push({ meta: event.segment, frames: [], localEnd: 0, sourceEnd: 0, sequence: 0, stage: "buffering", closed: false });
        if (queue.length >= maxSegments) fault(new Error("Segment backlog reached its bound. Microphone released; retry protected pending segments."));
      } else if (event.type === "audio") {
        const item = queue.find(s => s.meta.id === event.segmentId);
        if (!item || item.closed) throw new Error("Audio belongs to an unavailable segment.");
        const frame = event.frame;
        const start = frame.startSample - item.meta.startSample, end = frame.endSample - item.meta.startSample;
        const sourceStart = frame.sourceStartSample - item.meta.sourceStartSample, sourceEnd = frame.sourceEndSample - item.meta.sourceStartSample;
        if (start !== item.localEnd || sourceStart !== item.sourceEnd) throw new Error("Segment sample rebasing is discontinuous.");
        item.frames.push({ ...frame, sequence: item.sequence++, startSample: start, endSample: end, sourceStartSample: sourceStart, sourceEndSample: sourceEnd });
        item.localEnd = end; item.sourceEnd = sourceEnd; queuedSamples += frame.pcm.length; acceptedSamples += frame.pcm.length; highWater = Math.max(highWater, queuedSamples);
        // The triggering frame is retained. Capture stops synchronously, so capacity exceeds the threshold by at most one frame.
        if (queuedSamples >= maxQueuedSamples) fault(new Error("Recognition backlog reached 20 seconds. Microphone released; accepted audio remains queued for recovery."));
      } else if (event.type === "segment-close") {
        const item = queue.find(s => s.meta.id === event.segment.id);
        if (item) { item.closed = true; item.meta = event.segment; }
      }
      update(); void pump();
    },
    async drain() { do { await pump(); } while (pumping); if (error) throw error; if (queue.some(s => !s.closed)) throw new Error("Close segment input before draining."); },
    async retry() { error = null; await pump(); if (error) throw error; },
    snapshot,
  };
}
