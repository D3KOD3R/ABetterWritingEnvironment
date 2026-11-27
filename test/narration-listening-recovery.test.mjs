import assert from "node:assert/strict";
import { createSegmentRouter } from "../services/audio/browser/segment-router.js";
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
}
