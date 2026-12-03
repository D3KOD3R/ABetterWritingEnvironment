import { createMicrophoneValidation } from "../services/audio/browser/microphone-validation.js";
import assert from "node:assert/strict";
import { createDictationController } from "../apps/editor/public/features/narration/dictation-controller.js";
import { startListeningSession } from "../services/audio/browser/listening-session.js";
import { renderDictationTransport } from "../apps/editor/public/features/narration/dictation-panel.js";

export async function runNarrationDictationControllerTest() {
  await validateInputAcceptance();
  const priorDocument = globalThis.document, priorWindow = globalThis.window;
  globalThis.document = { querySelector: () => null, querySelectorAll: () => [] };
  globalThis.window = { addEventListener() {} };
  try {
    let captureFailureCallback, releaseStart, captureStopped = 0, armed = 0, disarmed = 0, saved = 0;
    const state = { activePane: "narration", narrationSubpanel: "stt", projectFileStorageMode: "desktop-package", projectFilePath: "original-package", selectedSceneId: "scene", workspace: { project: { id: "project" } } };
    const controller = createDictationController({ state, render() {}, isFollowActive: () => false,
      vadFactory: async () => ({ dispose() {} }),
      inputFactory: () => ({ refresh: async () => {}, state: {} }),
      persistence: { async saveDictationSession() { saved++; } },
      listeningFactory: options => startListeningSession({ ...options, vadFactory: async () => ({ dispose() {}, snapshot: () => ({}) }), timers: { setInterval() {}, clearInterval() {} } }),
      beginCapture: async ({ onResources, onFailure }) => { captureFailureCallback = onFailure; onResources?.({ tracks: [{ readyState: "live" }], contextState: "running" }); return { async stop() { captureStopped++; onResources?.({ tracks: [{ readyState: "ended" }], contextState: "closed" }); } }; },
      request: async action => {
        if (action === "arm") { armed++; if (armed === 1) return new Promise(resolve => { releaseStart = () => resolve({ ownerId: "owner", captureEpoch: "epoch" }); }); return { ownerId: "input" }; }
        assert.equal(action, "disarm"); disarmed++; return {};
      },
    });
    Object.assign(state.dictationView, { model: { ready: true }, runtime: { ready: true, recordingReady: true }, settings: { liveModelId: "model", setupComplete: true, microphoneValidation: {version:1,deviceId:"",channel:0}, refinementPreference:"deferred" }, permission: "granted", devices: [{ deviceId: "default" }] });
    const recording = controller.handle("dictation-record", {});
    let navigationReleased = false;
    const transition = controller.stop().then(() => { navigationReleased = true; });
    while (!releaseStart) await new Promise(resolve => setImmediate(resolve));
    assert.equal(navigationReleased, false);
    // A route change cannot outrun a delayed physical arm. Silence creates no engine/file.
    releaseStart(); await Promise.all([recording, transition]);
    assert.equal(captureStopped, 1); assert.ok(disarmed >= 1); assert.equal(saved, 0);
    assert.equal(controller.isActive(), false);
    await controller.handle("dictation-test", {}); assert.equal(state.dictationView.testing, true);
    await controller.stopTest(); assert.equal(captureStopped, 2); assert.equal(saved, 0);
    assert.equal(state.dictationView.locked, false); assert.equal(controller.isActive(), false);
    // Hardware release must not turn an actionable failure into an ordinary successful stop.
    await controller.handle("dictation-test", {});
    captureFailureCallback(new Error("Selected input channel is unavailable."));
    await controller.stopTest();
    assert.equal(state.dictationView.active, false);
    assert.equal(state.dictationView.recovery, true);
    assert.match(state.dictationView.status, /Recovery required: Selected input channel is unavailable/);
    assert.match(renderDictationTransport({ armed: true, active: true }), /is-recording/);
    assert.match(renderDictationTransport({ armed: true, active: true, recording: true }), /is-recording/);
    assert.doesNotMatch(renderDictationTransport({ armed: false, active: false, busy: true }), /is-recording|is-ready/);
    // This test owns a fake PCM source, but uses the production acceptance/release path.
    // No engine, manuscript insertion or project recording route is allowed during testing.
    document.querySelector = () => null;
    let pcmInput, disposed=0, stopped=0, released=0, writes=0, deferCapture=false, releaseCapture;
    let settings={deviceId:'mic',channel:0,liveModelId:'model',refinementPreference:'deferred'};
    const onboarding={activePane:'narration',narrationSubpanel:'stt',projectFileStorageMode:'desktop-package',selectedSceneId:'scene'};
    const setupController=createDictationController({state:onboarding,render(){},isFollowActive:()=>false,
      inputFactory:()=>({refresh:async()=>{},state:{}}),
      vadFactory:async()=>({classify:()=>({speech:true,rms:.1,peak:.2}),dispose(){disposed++;}}),
      beginCapture:async options=>{pcmInput=options;if(deferCapture)await new Promise(resolve=>{releaseCapture=resolve;});let ended=false;return {async stop(){if(!ended)stopped++;ended=true;}};},
      request:async(action,payload)=>{
        if(action==='arm')return {ownerId:'test-owner'};
        if(action==='disarm'){released++;return {};}
        if(action==='settings'){assert.equal(stopped,released,'physical input and lease release precede settings');writes++;settings={...settings,...payload};return {settings};}
        if(action==='models')return {settings,models:[],runtime:{ready:true,recordingReady:true},model:{ready:true}};
        throw new Error('Input testing may not call '+action);
      },
    });
    Object.assign(onboarding.dictationView,{settings,deviceId:'mic',permission:'granted',devices:[{deviceId:'mic',groupId:'group'}]});
    await setupController.handle('dictation-test');
    pcmInput.onFrame({pcm:new Int16Array(320)});await setupController.stopTest();
    assert.equal(writes,0,'cancelled partial speech is not durable validation');
    await setupController.handle('dictation-test');
    for(let i=0;i<60;i++)pcmInput.onFrame({pcm:new Int16Array(320)});
    // Let the queued automatic stop settle before asserting its persisted result.
    for(let i=0;i<20 && !writes;i++)await new Promise(resolve=>setImmediate(resolve));
    assert.equal(writes,1);assert.equal(disposed,2);assert.equal(stopped,2);assert.equal(released,2);
    assert.equal(onboarding.dictationView.testing,false);assert.equal(onboarding.dictationView.active,false);
    assert.deepEqual(settings.microphoneValidation,{version:1,deviceId:'mic',channel:0,groupId:'group'});
    assert.equal(onboarding.dictationView.accordion.target,'refinement','completed model/preference stages are retained after an input retest');
    assert.match(onboarding.dictationView.status,/Microphone validated/);
    // Cancel while the browser is still acquiring capture. Late frames cannot validate,
    // and the eventually acquired track must be released before navigation can finish.
    deferCapture=true;
    const delayedTest=setupController.handle('dictation-test');
    for(let i=0;i<20&&!releaseCapture;i++)await new Promise(resolve=>setImmediate(resolve));
    assert.ok(releaseCapture);
    const cancelled=setupController.stopTest();
    for(let i=0;i<80;i++)pcmInput.onFrame({pcm:new Int16Array(320)});
    releaseCapture();await Promise.all([delayedTest,cancelled]);
    assert.equal(writes,1);assert.equal(disposed,3);assert.equal(stopped,3);assert.equal(released,3);
    onboarding.activePane='world';await setupController.refresh();
    let observe, replacements = 0, anchorCallbacks, listeningOptions, relocated, applied;
    const transport = { set outerHTML(_value) { replacements++; } };
    document.querySelector = selector => selector === '[data-dictation-transport]' ? transport : null;
    const steadyState = { ...state, workspace: { project: { id:'project' } } };
    const steady = createDictationController({ state:steadyState,render(){},isFollowActive:()=>false,inputFactory:()=>({refresh:async()=>{},state:{}}),
      manuscript:{begin(options){anchorCallbacks=options;},apply(events,meta){applied={events,meta};}},
      listeningFactory:async options=>{listeningOptions=options;observe=options.changed;return {isFinished:()=>false,relocate(next){relocated=next;}};},
    });
    Object.assign(steadyState.dictationView,{model:{ready:true},runtime:{ready:true,recordingReady:true},settings:{liveModelId:'model',setupComplete:true,microphoneValidation:{version:1,deviceId:'',channel:0},refinementPreference:'deferred'},permission:'granted',devices:[{deviceId:'default'}]});
    await steady.handle('dictation-record',{});
    const snapshot={lifecycle:{armed:true,phase:'recording'},router:{queueSegments:1,stages:[],completed:[]},resources:{tracks:[{readyState:'live'}],contextState:'running'}};
    observe(snapshot);const rendered=replacements;
    anchorCallbacks.relocate(1);
    assert.deepEqual(relocated,{projectId:'project',sceneId:'scene',activeProjectRoot:'original-package',anchorId:1});
    const metadata={id:'segment',destination:relocated},events=[{utteranceId:'1',status:'final',text:'words'}];
    listeningOptions.insert(events,metadata);assert.deepEqual(applied,{events,meta:metadata},'controller must preserve router destination metadata');
    for(let i=0;i<100;i++)observe({...snapshot,transportCalls:i});
    assert.equal(replacements,rendered,'frame telemetry must leave the author’s active Stop control stable');
  } finally {
    if (priorDocument === undefined) delete globalThis.document; else globalThis.document = priorDocument;
    if (priorWindow === undefined) delete globalThis.window; else globalThis.window = priorWindow;
  }
}

async function validateInputAcceptance() {
  const classifier = { classify(pcm) { const rms=Math.sqrt(pcm.reduce((sum,x)=>sum+(x/32768)**2,0)/pcm.length);return {speech:rms>0,rms,peak:Math.max(...pcm.map(x=>Math.abs(x)))/32768}; } };
  const frame=amplitude=>new Int16Array(320).fill(amplitude);
  for (const amplitude of [0,100,32767]) {
    const validator=createMicrophoneValidation(classifier);
    for(let i=0;i<200;i++) assert.equal(validator.feed(frame(amplitude)).passed,false,'silence, low gain and clipping cannot pass');
  }
  const validator=createMicrophoneValidation(classifier);
  assert.equal(validator.feed(frame(3000)).passed,false,'one noise transient is insufficient');
  for(let i=0;i<120;i++)validator.feed(frame(0));
  for(let i=0;i<59;i++)assert.equal(validator.feed(frame(3000)).passed,false);
  assert.equal(validator.feed(frame(3000)).passed,true,'sustained usable speech completes without a manual stop');
  const clipping=createMicrophoneValidation(classifier);
  for(let i=0;i<59;i++)clipping.feed(frame(3000));
  assert.equal(clipping.feed(frame(32767)).state,'clipping');
  assert.equal(clipping.feed(frame(3000)).passed,false,'clipping restarts acceptance');
}
