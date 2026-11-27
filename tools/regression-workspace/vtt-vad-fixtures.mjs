import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createLocalVad } from '../../services/audio/browser/webrtc-vad.js';
import { createCaptureLifecycle } from '../../services/audio/browser/capture-lifecycle.js';

// Caller-owned deterministic measurements; never a source of invented live telemetry or microphone PCM.
export async function measureVadFixtures(pcm) {
  const source=Int16Array.from({length:pcm.length/2},(_,i)=>pcm.readInt16LE(i*2));
  let seed=42;const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1;};
  const variants=[['original',source],['quiet-minus20dB',Int16Array.from(source,x=>Math.round(x*.1))],['rapid-1.5x',Int16Array.from({length:Math.floor(source.length/1.5)},(_,i)=>source[Math.floor(i*1.5)])],['silence',new Int16Array(160000)],['synthetic-fan',Int16Array.from({length:160000},(_,i)=>Math.round(120*Math.sin(2*Math.PI*100*i/16000)+60*noise()))],['synthetic-keyboard',Int16Array.from({length:160000},(_,i)=>i%11200<640?Math.round(10000*noise()*Math.exp(-(i%11200)/120)):0)]];
  const bytes=await readFile(new URL('../../services/audio/browser/vendor/libfvad.wasm',import.meta.url)),measurements=[];
  for(const[name,samples]of variants){
    let time=0,positive=0,frames=0;const events=[],vad=await createLocalVad(bytes),live=createCaptureLifecycle({epoch:name,now:()=>time,emit:e=>{if(e.type!=='audio')events.push(e);}}),start=performance.now();
    for(let i=0;i+320<=samples.length;i+=320){time+=20;const pcm=samples.slice(i,i+320),decision=vad.classify(pcm);positive+=Number(decision.speech);frames++;live.feed({pcm,startSample:i,endSample:i+320,sourceStartSample:i,sourceEndSample:i+320,sourceSampleRate:16000},decision);}
    live.disarm();const starts=events.filter(e=>e.type==='segment-start');
    assert.equal(starts.length,name.startsWith('synthetic')||name==='silence'?0:1,`${name}: speech/noise segmentation`);
    measurements.push({name,frames,speechFrames:positive,classifierPositiveFraction:positive/frames,segments:starts.length,firstConfirmationSample:starts[0]?.segment.confirmationSample,firstRetainedSample:starts[0]?.segment.startSample,elapsedMs:performance.now()-start,ringBytes:live.snapshot().ring.bytes,wasmBytes:vad.snapshot().wasmMemoryBytes});vad.dispose();
  }
  return {inputMode:'Deterministic fixture clock; quiet/speed transformations and synthetic noise, not physical room/keyboard tests',measurements,limits:'No labeled phoneme ground truth, cough/door/TV fixtures or general false-positive/negative rate. Noise classifier positives are not application activations.'};
}
