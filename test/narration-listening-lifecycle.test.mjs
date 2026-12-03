import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createCaptureLifecycle, createPcmRing, SPEECH_CONFIRM_FRAMES } from "../services/audio/browser/capture-lifecycle.js";
import { createSegmentRouter } from "../services/audio/browser/segment-router.js";
import { createLocalVad } from "../services/audio/browser/webrtc-vad.js";
import { startListeningSession } from "../services/audio/browser/listening-session.js";

const flush = () => new Promise(resolve => setImmediate(resolve));
function source() {
  let end = 0;
  return (length = 320) => { const start = end; end += length; return { pcm: Int16Array.from({ length }, (_, i) => (start + i) % 32767), startSample: start, endSample: end, sourceSampleRate: 48000, sourceStartSample: start * 3, sourceEndSample: end * 3 }; };
}

export async function runNarrationListeningLifecycleTest() {
  const binary = await readFile(new URL("../services/audio/browser/vendor/libfvad.wasm", import.meta.url));
  const vad = await createLocalVad(binary);
  for (let i = 0; i < 100; i++) assert.equal(vad.classify(new Int16Array(320)).speech, false);
  assert.equal(vad.snapshot().probabilityAvailable, false);
  vad.dispose(); vad.dispose(); assert.throws(() => vad.classify(new Int16Array(320)), /active/);
  await assert.rejects(createLocalVad(new Uint8Array(2)), /integrity/);

  // Reproducible noise transients that defeated the earlier 60 ms confirmation must not arm segments.
  let seed = 42;
  const noise = () => { seed = (Math.imul(seed,1664525)+1013904223) >>> 0; return seed/4294967296*2-1; };
  for (const kind of ["fan", "keyboard"]) {
    const classifier = await createLocalVad(binary); let clock = 0, starts = 0;
    const capture = createCaptureLifecycle({ now:()=>clock, emit:event=>{if(event.type==='segment-start')starts++;} });
    for(let offset=0;offset<160000;offset+=320){
      const pcm=Int16Array.from({length:320},(_,j)=>{const i=offset+j;return Math.round(kind==='fan'?120*Math.sin(2*Math.PI*100*i/16000)+60*noise():i%11200<640?10000*noise()*Math.exp(-(i%11200)/120):0);});
      clock+=20;capture.feed({pcm,startSample:offset,endSample:offset+320,sourceStartSample:offset,sourceEndSample:offset+320,sourceSampleRate:16000},classifier.classify(pcm));
    }
    assert.equal(starts,0,`${kind} fixture must not create recordings or reset speech inactivity`);assert.equal(capture.snapshot().lastSpeech,0);classifier.dispose();
  }

  const ring = createPcmRing(3);
  ring.append(Int16Array.of(1,2), 0); ring.append(Int16Array.of(3,4,5), 2);
  assert.deepEqual([...ring.snapshot().pcm], [3,4,5]); assert.equal(ring.metrics().bytes, 6);
  ring.clear(); assert.equal(ring.snapshot().pcm.length, 0);

  let time = 0; const events = [], next = source();
  const live = createCaptureLifecycle({ epoch: "epoch", destination: { sceneId: "original" }, now: () => time, emit: e => events.push(e) });
  const feed = speech => { time += 20; live.feed(next(), { speech }); };
  for (let i = 0; i < 100; i++) feed(false);
  assert.equal(events.filter(e => e.type === "segment-start").length, 0);
  for (let i = 0; i < SPEECH_CONFIRM_FRAMES; i++) feed(true);
  const first = events.find(e => e.type === "segment-start").segment;
  assert.equal(first.preRollSamples, 8000); assert.ok(first.startSample < first.estimatedOnsetSample);
  for (let i = 0; i < 245; i++) feed(false);
  assert.equal(live.snapshot().phase, "recording", "4.9 s is not an endpoint");
  for (let i = 0; i < SPEECH_CONFIRM_FRAMES; i++) feed(true);
  assert.equal(events.filter(e => e.type === "segment-start").length, 1, "confirmed resumption resets the endpoint");
  for (let i = 0; i < 250; i++) feed(false);
  assert.equal(live.snapshot().phase, "listening");
  const close = events.find(e => e.type === "segment-close");
  assert.equal(close.at - live.snapshot().lastSpeech, 5000);
  for (let i = 0; i < 750; i++) feed(false);
  for (let i = 0; i < SPEECH_CONFIRM_FRAMES; i++) feed(true);
  const starts = events.filter(e => e.type === "segment-start");
  assert.equal(starts.length, 2); assert.ok(starts[1].segment.startSample > close.segment.endSample, "unrecorded idle gap must not be fabricated into a file");
  assert.equal(starts[1].segment.destination.sceneId, "original");
  const lastSpeech = live.snapshot().lastSpeech;
  time = lastSpeech + 299999; live.tick(); assert.equal(live.isArmed(), true);
  time++; live.tick(); assert.equal(live.isArmed(), false);
  assert.equal(live.snapshot().ring.occupancySamples, 0);
  live.tick(); assert.equal(events.filter(e => e.type === "disarm").length, 1);

  // A continuous 250 s sample clock crosses the production rollover cap without overlap or loss.
  time = 0; const continuous = [], continuousNext = source();
  const long = createCaptureLifecycle({ epoch: "long", now: () => time, emit: e => continuous.push(e) });
  for (let i = 0; i < 12500; i++) { time += 20; long.feed(continuousNext(), { speech: true }); }
  long.disarm();
  const ranges = continuous.filter(e => e.type === "segment-close").map(e => e.segment);
  assert.equal(ranges.length, 2); assert.equal(ranges[0].endSample, ranges[1].startSample);
  assert.equal(ranges[1].estimatedOnsetSample,undefined);assert.equal(ranges[1].confirmationSample,undefined);
  assert.ok(ranges[0].lastSpeechSample<=ranges[0].endSample,'successor speech must not leak into closed-file markers');
  assert.equal(ranges[0].endSample - ranges[0].startSample, 230 * 16000);
  assert.equal(continuous.filter(e => e.type === "audio").reduce((n,e) => n + e.frame.pcm.length, 0), 250 * 16000);
  assert.ok(long.snapshot().decisions.length <= 300);
  assert.throws(() => createCaptureLifecycle({ silenceSeconds: 0 }), /1–60/);
  const custom = createCaptureLifecycle({ silenceSeconds: 1, now: () => time }); const customNext = source();
  for (let i = 0; i < SPEECH_CONFIRM_FRAMES; i++) { time += 20; custom.feed(customNext(), { speech: true }); }
  time += 1000; custom.tick(); assert.equal(custom.snapshot().phase, "listening");
  assert.throws(() => custom.tick(time - 1), /Non-monotonic/);

  // A click during VAD confirmation seals already accepted onset at the old anchor.
  // Subsequent audio must start exactly at the cut, without borrowing old pre-roll.
  let cutTime=0;const cutEvents=[],cutNext=source();
  const cut=createCaptureLifecycle({epoch:'cut',destination:{projectId:'p',sceneId:'s',activeProjectRoot:'root',anchorId:0},now:()=>cutTime,emit:e=>cutEvents.push(e)});
  for(let i=0;i<3;i++){cutTime+=20;cut.feed(cutNext(),{speech:true});}
  assert.throws(()=>cut.relocate({projectId:'other',sceneId:'s',activeProjectRoot:'root',anchorId:1}),/Invalid/);
  cut.relocate({projectId:'p',sceneId:'s',activeProjectRoot:'root',anchorId:1});
  for(let i=0;i<8;i++){cutTime+=20;cut.feed(cutNext(),{speech:true});}
  cut.disarm();
  const cutSegments=cutEvents.filter(e=>e.type==='segment-close').map(e=>e.segment);
  assert.equal(cutSegments.length,2);assert.equal(cutSegments[0].endSample,960);assert.equal(cutSegments[1].startSample,960);
  assert.deepEqual(cutSegments.map(s=>s.destination.anchorId),[0,1]);
  assert.equal(cutEvents.filter(e=>e.type==='audio').reduce((n,e)=>n+e.frame.pcm.length,0),3520);

  // Failed acknowledgement retries publication stage only, preserving ordering and exact rebasing.
  let acknowledgements = 0, saves = 0, finalizes = 0; const sent = [], opened = [];
  const router = createSegmentRouter({
    open: async meta => { opened.push(meta.id); return { id: meta.id }; },
    send: async (session, frame) => { sent.push({ id: session.id, frame }); return { events: [] }; },
    finalize: async session => { finalizes++; return { record: { id: session.id, events: [], sampleCount: 320 } }; },
    insert() {}, save: async () => { saves++; }, acknowledge: async () => { if (++acknowledgements === 1) throw new Error("lost acknowledgement"); },
  });
  for (let i = 0; i < 2; i++) {
    const start = 16000 * i, meta = { id: `segment${i}`, startSample: start, sourceStartSample: start * 3 };
    router.accept({ type: "segment-start", segment: meta });
    router.accept({ type: "audio", segmentId: meta.id, frame: { pcm: new Int16Array(320), startSample: start, endSample: start+320, sourceStartSample: start*3, sourceEndSample: (start+320)*3, sourceSampleRate: 48000 } });
    router.accept({ type: "segment-close", segment: { ...meta, endSample: start+320 } });
  }
  await assert.rejects(router.drain(), /acknowledgement/);
  assert.equal(saves, 1); await router.retry(); await router.drain();
  assert.equal(saves, 2); assert.equal(finalizes, 2); assert.deepEqual(opened, ["segment0", "segment1"]);
  assert.ok(sent.every(s => s.frame.sequence === 0 && s.frame.startSample === 0 && s.frame.sourceStartSample === 0));
  assert.equal(router.snapshot().queuedSamples, 0);

  // A sub-batch and its close arriving in the same turn must self-wake after the old pump settles.
  let published = 0;
  const closing = createSegmentRouter({ open: async () => ({}), send: async () => ({ events: [] }), finalize: async () => ({ record: { id:"short", events:[], sampleCount:320 } }), insert() {}, save: async () => { published++; }, acknowledge: async () => {} });
  const shortMeta = { id:"short", startSample:0, sourceStartSample:0 };
  closing.accept({ type:"segment-start", segment:shortMeta }); await flush();
  closing.accept({ type:"audio", segmentId:"short", frame:source()() });
  closing.accept({ type:"segment-close", segment:{ ...shortMeta, endSample:320 } });
  await flush(); assert.equal(published,1,"no extra frame or explicit drain should be required");

  // Inactivity releases actual capture before waiting for publication; no ASR session for pure silence.
  time = 0; let captureArgs, released = 0, disposed = 0, tick, disarmed = 0; const actions = [];
  const session = await startListeningSession({ destination: { sceneId: "original" }, now: () => time,
    timers: { setInterval(fn) { tick = fn; return 1; }, clearInterval() {} },
    vadFactory: async () => ({ classify: () => ({ speech: false }), snapshot: () => ({}), dispose() { disposed++; } }),
    captureFactory: async args => { captureArgs = args; args.onResources({ tracks: [{ readyState: "live" }], contextState: "running" }); return { async stop() { released++; args.onResources({ tracks: [{ readyState: "ended" }], contextState: "closed" }); } }; },
    request: async action => { actions.push(action); if (action === "disarm") disarmed++; return { ownerId: "owner", captureEpoch: "epoch" }; }, save() {}, insert() {},
  });
  const idleNext = source(); captureArgs.onFrame(idleNext());
  time = 299999; tick(); assert.equal(released, 0);
  time = 300000; tick(); await flush();
  assert.equal(released, 1); assert.equal(disposed, 1); assert.equal(disarmed, 1);
  assert.equal(session.snapshot().resources.contextState, "closed");
  assert.deepEqual(actions, ["arm", "disarm"]); await session.stop(); assert.equal(released, 1);
}
