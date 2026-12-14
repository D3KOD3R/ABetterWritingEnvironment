import assert from "node:assert/strict";
import { createDictationJournal } from "../services/audio/src/dictation-journal.ts";
import { createDictationEngine, probeDictationRuntime } from "../services/audio/src/dictation-engine.ts";

export async function runNarrationDictationJournalTest() {
  const identity = { sessionId: "session", captureEpoch: "epoch", projectId: "project", sceneId: "scene" };
  const journal = createDictationJournal(identity);
  const event = { ...identity, utteranceId: "one", revision: 1, status: "partial", text: "first", startSample: 0, endSample: 16000, timestampSource: "engine", timestampGranularity: "utterance", modelId: "model", modelRevision: "revision", runtimeVersion: "runtime" };
  assert.equal(journal.accept(event), true);
  assert.equal(journal.accept(event), false);
  assert.equal(journal.accept({ ...event, revision: 2, text: "final text", status: "final" }), true);
  // Even a higher revision cannot resurrect or rewrite an accepted final.
  assert.equal(journal.accept({ ...event, revision: 99, text: "late" }), false);
  assert.equal(journal.accept({ ...event, revision: 100, status: "final", text: "duplicate" }), false);
  assert.equal(journal.accept({ ...event, utteranceId: "two", captureEpoch: "old" }), false);
  assert.equal(journal.accept({ ...event, utteranceId: "two", projectId: "another" }), false);
  assert.throws(() => journal.accept({ ...event, utteranceId: "two", endSample: -1 }), /Invalid/);
  const snapshot = journal.snapshot(); snapshot[0].text = "mutated consumer";
  assert.equal(journal.snapshot()[0].text, "final text");
  journal.close();
  assert.equal(journal.accept({ ...event, utteranceId: "two" }), false);

  let released = 0, failEncoding = true, stops = 0;
  const engine = createDictationEngine({
    openAdapter: () => ({ ready: Promise.resolve({ runtime: "fixture", nativeVersion: 1 }), request: async (message) => { if (message.type === "stop") stops++; return { events: [] }; }, close() {} }),
    encodeRecording: async () => { if (failEncoding) throw new Error("storage encoder failed"); return Buffer.from("fLaC fixture"); },
    verifyRecording: async () => {},
  });
  const session = await engine.start({ retentionPolicy: "until-durable-save", projectId: "project", sceneId: "scene", lease: { path: "fixture", model: { id: "fixture", revision: "pinned" }, release: () => released++ } });
  const frame = { ...session, sequence: 0, sampleRate: 16000, startSample: 0, endSample: 4000, sourceSampleRate: 48000, sourceStartSample: 0, sourceEndSample: 12000, pcm16Base64: Buffer.alloc(8000).toString("base64") };
  await assert.rejects(engine.audio({ ...frame, sequence: 1 }), /Discontinuous/);
  await assert.rejects(engine.audio({ ...frame, captureEpoch: "stale" }), /Stale/);
  assert.equal((await engine.audio(frame)).sampleCount, 4000);
  assert.equal((await engine.audio(frame)).sampleCount, 4000, "lost response retries do not append duplicate PCM");
  await assert.rejects(engine.audio({ ...frame, sampleRate: 48000 }), /Discontinuous/);
  await assert.rejects(engine.audio({ ...frame, pcm16Base64: Buffer.alloc(8000, 1).toString("base64") }), /Discontinuous/);
  // Failed encoding retains the session and model lease for an explicit retry.
  await assert.rejects(engine.stop(session.sessionId), /encoder failed/);
  assert.equal(engine.isActive(), true); assert.equal(released, 0);
  failEncoding = false;
  const completed = await engine.stop(session.sessionId);
  assert.equal(stops, 1); assert.equal(completed.record.status, "stopped");
  assert.equal(completed.record.sampleCount, 4000); assert.equal(released, 1); assert.equal(engine.isActive(), false);
  const unavailable = await probeDictationRuntime("abe-definitely-missing-python-runtime");
  assert.equal(unavailable.ready, false);
  let providerCalls=0, retainedBytes=0, failedLeaseReleased=0;
  const failing=createDictationEngine({openAdapter:()=>({ready:Promise.resolve({runtime:'fixture',nativeVersion:1}),request:async()=>{providerCalls++;throw new Error('inference unavailable');},close(){}}),
    encodeRecording:async pcm=>{retainedBytes=pcm.length;return Buffer.from('fLaC fixture');},verifyRecording:async()=>{},
  });
  const failedSession=await failing.start({retentionPolicy:'until-durable-save',projectId:'project',sceneId:'scene',lease:{path:'fixture',model:{id:'fixture',revision:'pinned'},release:()=>{failedLeaseReleased++;}}});
  const first={...frame,...failedSession};
  assert.match((await failing.audio(first)).inferenceError,/inference unavailable/);
  assert.equal((await failing.audio(first)).sampleCount,4000);
  await failing.audio({...first,sequence:1,startSample:4000,endSample:8000,sourceStartSample:12000,sourceEndSample:24000});
  const failed=await failing.stop(failedSession.sessionId);
  assert.equal(providerCalls,1,'drain protected PCM after inference failure without retrying the failed provider');
  assert.equal(retainedBytes,16000);assert.equal(failed.record.sampleCount,8000);assert.equal(failed.record.status,'failed');assert.equal(failedLeaseReleased,1);
  let ramCalls=0, ramStops=0, ramReleased=0;
  const ram=createDictationEngine({
    openAdapter:()=>({ready:Promise.resolve({runtime:'fixture',nativeVersion:1}),request:async message=>{
      if(message.type==='stop') { ramStops++; return {events:[{utteranceId:'final',revision:1,status:'final',text:'saved words',startSample:0,endSample:16000,timestampSource:'engine',timestampGranularity:'utterance'}]}; }
      ramCalls++; return {events:[]};
    },close(){}}),
    encodeRecording:async()=>{throw new Error('RAM-only may not encode');},verifyRecording:async()=>{throw new Error('RAM-only may not verify audio');},
  });
  const ramSession=await ram.start({projectId:'project',sceneId:'scene',lease:{path:'fixture',model:{id:'fixture',revision:'pinned'},release:()=>ramReleased++}});
  for(let i=0;i<240;i++) {
    const next={...ramSession,sequence:i,sampleRate:16000,startSample:i*16000,endSample:(i+1)*16000,sourceSampleRate:16000,sourceStartSample:i*16000,sourceEndSample:(i+1)*16000,pcm16Base64:Buffer.alloc(32000).toString('base64')};
    await ram.audio(next); await ram.audio(next);
    assert.equal(ram.bufferSnapshot().retainedPcmBytes,0,'accepted PCM never accumulates for a recording');
  }
  const textOnly=await ram.stop(ramSession.sessionId);
  assert.equal(textOnly.kind,'text-only');assert.equal(textOnly.record,undefined);assert.equal(textOnly.contentBase64,undefined);
  assert.equal(textOnly.text.captureEpoch,ramSession.captureEpoch);assert.equal(textOnly.text.events[0].text,'saved words');
  assert.equal(ramCalls,240);assert.equal(ramStops,1);assert.equal(ramReleased,1);
  const noFallback=createDictationEngine({openAdapter:()=>({ready:Promise.resolve({runtime:'fixture'}),request:async()=>{throw new Error('recognizer failed');},close(){}}),encodeRecording:async()=>{throw new Error('forbidden fallback');}});
  const broken=await noFallback.start({projectId:'project',sceneId:'scene',lease:{path:'fixture',model:{id:'fixture',revision:'pinned'},release(){}}});
  assert.match((await noFallback.audio({...frame,...broken})).inferenceError,/cannot be recovered/);
  const incomplete=await noFallback.stop(broken.sessionId);
  assert.equal(incomplete.kind,'text-only');assert.match(incomplete.message,/cannot be recovered/);

}
