import assert from "node:assert/strict";
import { createSegmentRouter } from "../services/audio/browser/segment-router.js";
import { createDictationTextSession } from "../apps/editor/public/features/narration/dictation-manuscript.js";
import { startListeningSession } from "../services/audio/browser/listening-session.js";
const flush = () => new Promise(resolve => setImmediate(resolve));
const frame = (start, count=320) => ({ pcm:new Int16Array(count), startSample:start, endSample:start+count, sourceStartSample:start*3, sourceEndSample:(start+count)*3, sourceSampleRate:48000 });
export async function runNarrationListeningRecoveryTest() {
  let finishFirst; const opened=[], published=[], acknowledged=[];
  const router = createSegmentRouter({ open:async meta=>{opened.push(meta.id);return { id:meta.id };}, send:async()=>({events:[]}), insert(){},
    finalize:async session=>{if(session.id==='one')await new Promise(resolve=>{finishFirst=resolve;});return {record:{id:session.id,events:[],sampleCount:320}};},
    save:async record=>{published.push(record.id);},acknowledge:async record=>{acknowledged.push(record.id);},
  });
  const add=(id,start)=>{const meta={id,startSample:start,sourceStartSample:start*3};router.accept({type:'segment-start',segment:meta});router.accept({type:'audio',segmentId:id,frame:frame(start)});router.accept({type:'segment-close',segment:{...meta,endSample:start+320}});};
  add('one',0);await flush();add('two',80000);await flush();
  assert.deepEqual(opened,['one']);assert.equal(router.snapshot().queueSegments,2);
  finishFirst();await router.drain();assert.deepEqual(published,['one','two']);assert.deepEqual(acknowledged,published);

  let releaseSend, faults=0;const bounded=createSegmentRouter({maxQueuedSamples:640,open:async()=>({}),send:async()=>{await new Promise(r=>{releaseSend=r;});return {events:[]};},finalize:async()=>({record:{id:'bounded',events:[]}}),insert(){},save:async()=>{},acknowledge:async()=>{},failed:()=>{faults++;}});
  bounded.accept({type:'segment-start',segment:{id:'bounded',startSample:0,sourceStartSample:0}});await flush();
  bounded.accept({type:'audio',segmentId:'bounded',frame:frame(0)});bounded.accept({type:'audio',segmentId:'bounded',frame:frame(320)});await flush();
  assert.equal(faults,1);assert.equal(bounded.snapshot().queuedSamples,640,'overflow trigger is retained for retry');
  bounded.accept({type:'segment-close',segment:{id:'bounded',startSample:0,sourceStartSample:0,endSample:640}});
  const retry=bounded.retry();await flush();releaseSend();await retry;await bounded.drain();assert.equal(bounded.snapshot().processedSamples,640);

  // A failed save cannot hold a physical microphone through the 300-second deadline.
  let time=0,args,tick,stops=0,saves=0,failSave=true;const requests=[];
  const session=await startListeningSession({destination:{projectId:'p',sceneId:'s',activeProjectRoot:'original'},now:()=>time,
    timers:{setInterval(fn){tick=fn;},clearInterval(){}},vadFactory:async()=>({classify:()=>({speech:true}),snapshot:()=>({}),dispose(){}}),
    captureFactory:async options=>{args=options;options.onResources({tracks:[{readyState:'live'}],contextState:'running'});return {async stop(){stops++;options.onResources({tracks:[{readyState:'ended'}],contextState:'closed'});}};},
    request:async(action)=>{requests.push(action);if(action==='arm')return {ownerId:'owner',captureEpoch:'epoch'};if(action==='start')return {sessionId:'session'};if(action==='audio')return {events:[]};if(action==='stop')return {record:{id:'session',events:[],sampleCount:2560}};return {};},
    insert(){},save:async()=>{saves++;if(failSave)throw new Error('disk unavailable');},
  });
  for(let i=0;i<8;i++){time+=20;args.onFrame(frame(i*320));}await flush();
  time+=300000;tick();await flush();await flush();
  assert.equal(stops,1);assert.equal(session.snapshot().resources.contextState,'closed');assert.match(session.snapshot().router.error,/disk unavailable/);
  assert.equal(requests.includes('disarm'),false,'host reservation protects failed publication');
  failSave=false;await session.retry();assert.equal(saves,2);assert.equal(stops,1);assert.equal(session.isFinished(),true);
  // Relocation while finalization is blocked retains the original segment destination.
  // A second click while the successor buffers must preserve exact contiguous PCM and
  // the single physical owner, then insert all results in native chronological order.
  let clock=0, input, opens=0, hardwareStops=0, releaseFinal, body="Base", boundaryTime;
  const text=createDictationTextSession({offset:0,read:()=>body,insert:(at,t)=>{body=body.slice(0,at)+t+body.slice(at);}});
  const starts=[],samples=[],destinations=[],records=[];
  const relocation=await startListeningSession({destination:{projectId:'p',sceneId:'s',activeProjectRoot:'root',anchorId:0},now:()=>clock,
    timers:{setInterval(){},clearInterval(){}},vadFactory:async()=>({classify:()=>({speech:true}),snapshot:()=>({}),dispose(){}}),
    captureFactory:async options=>{opens++;input=options;return {async stop(){hardwareStops++;}};},
    request:async(action,payload)=>{
      if(action==='arm')return {ownerId:'one-owner',captureEpoch:'moving'};
      if(action==='start'){starts.push(payload.segmentId);return {sessionId:payload.segmentId};}
      if(action==='audio'){samples.push({...payload,pcm16Base64:undefined});return {events:[{sessionId:payload.sessionId,utteranceId:'1',status:'partial',text:'pending'}]};}
      if(action==='stop'){
        if(payload.sessionId==='moving:1')await new Promise(r=>{releaseFinal=r;});
        const words={'moving:1':'old','moving:2':'new'};
        return {record:{id:payload.sessionId,sampleCount:2560,events:[{sessionId:payload.sessionId,utteranceId:'1',status:'final',text:words[payload.sessionId]}]}};
      }
      return {};
    },insert:(events,meta)=>{destinations.push(meta.destination.anchorId);text.apply(events,meta);},save:async record=>records.push(record.id),
  });
  const move=at=>text.relocate(at,anchorId=>relocation.relocate({projectId:'p',sceneId:'s',activeProjectRoot:'root',anchorId}));
  // Listening clicks create no recording and do not reset the last-speech clock.
  move(4);assert.equal(relocation.snapshot().lifecycle.lastSpeech,0);assert.equal(starts.length,0);
  move(0);
  for(let i=0;i<8;i++){clock+=20;input.onFrame(frame(i*320));}await flush();
  boundaryTime=relocation.snapshot().lifecycle.lastSpeech;
  move(4);await flush();assert.ok(releaseFinal);assert.equal(hardwareStops,0);
  for(let i=8;i<16;i++){clock+=20;input.onFrame(frame(i*320));}await flush();
  assert.equal(relocation.snapshot().lifecycle.lastSpeech,boundaryTime+160);
  assert.equal(relocation.snapshot().router.queueSegments,2);assert.deepEqual(starts,['moving:1']);
  // No new samples between repeated clicks means no empty intermediate segment.
  move(1);move(4);
  assert.equal(relocation.snapshot().router.queueSegments,2);
  releaseFinal();await flush();await relocation.stop();
  assert.equal(body,'old Base new');assert.equal(opens,1);assert.equal(hardwareStops,1);
  assert.deepEqual(records,['moving:1','moving:2']);assert.ok(destinations.includes(2)&&destinations.includes(3));
  assert.equal(samples.reduce((n,f)=>n+f.endSample-f.startSample,0),5120);
  const boundaries=relocation.snapshot().lifecycle.events.filter(e=>e.type==='segment-close').map(e=>e.segment);
  assert.equal(boundaries[0].endSample,boundaries[1].startSample);
  assert.equal(relocation.snapshot().router.processedSamples,5120);
  assert.throws(()=>relocation.relocate({}),/stopping|recovery/);

}
