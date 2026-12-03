import assert from "node:assert/strict";
import { createDictationController } from "../apps/editor/public/features/narration/dictation-controller.js";
import { startListeningSession } from "../services/audio/browser/listening-session.js";
import { renderDictationTransport } from "../apps/editor/public/features/narration/dictation-panel.js";

export async function runNarrationDictationControllerTest() {
  const priorDocument = globalThis.document, priorWindow = globalThis.window;
  globalThis.document = { querySelector: () => null, querySelectorAll: () => [] };
  globalThis.window = { addEventListener() {} };
  try {
    let captureFailureCallback, releaseStart, captureStopped = 0, armed = 0, disarmed = 0, saved = 0;
    const state = { activePane: "narration", narrationSubpanel: "stt", projectFileStorageMode: "desktop-package", projectFilePath: "original-package", selectedSceneId: "scene", workspace: { project: { id: "project" } } };
    const controller = createDictationController({ state, render() {}, isFollowActive: () => false,
      inputFactory: () => ({ refresh: async () => {}, state: {} }),
      persistence: { async saveDictationSession() { saved++; } },
      listeningFactory: options => startListeningSession({ ...options, vadFactory: async () => ({ dispose() {}, snapshot: () => ({}) }), timers: { setInterval() {}, clearInterval() {} } }),
      beginCapture: async ({ onResources, onFailure }) => { captureFailureCallback = onFailure; onResources?.({ tracks: [{ readyState: "live" }], contextState: "running" }); return { async stop() { captureStopped++; onResources?.({ tracks: [{ readyState: "ended" }], contextState: "closed" }); } }; },
      request: async action => {
        if (action === "arm") { armed++; if (armed === 1) return new Promise(resolve => { releaseStart = () => resolve({ ownerId: "owner", captureEpoch: "epoch" }); }); return { ownerId: "input" }; }
        assert.equal(action, "disarm"); disarmed++; return {};
      },
    });
    Object.assign(state.dictationView, { model: { ready: true }, runtime: { ready: true, recordingReady: true }, settings: { liveModelId: "model", setupComplete: true }, permission: "granted", devices: [{ deviceId: "default" }] });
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
    assert.match(renderDictationTransport({ armed: true, active: true }), /is-listening/);
    assert.match(renderDictationTransport({ armed: true, active: true, recording: true }), /is-recording/);
    assert.doesNotMatch(renderDictationTransport({ armed: false, active: false, busy: true }), /is-recording|is-ready/);
    let observe, replacements = 0, anchorCallbacks, listeningOptions, relocated, applied;
    const transport = { set outerHTML(_value) { replacements++; } };
    document.querySelector = selector => selector === '[data-dictation-transport]' ? transport : null;
    const steadyState = { ...state, workspace: { project: { id:'project' } } };
    const steady = createDictationController({ state:steadyState,render(){},isFollowActive:()=>false,inputFactory:()=>({refresh:async()=>{},state:{}}),
      manuscript:{begin(options){anchorCallbacks=options;},apply(events,meta){applied={events,meta};}},
      listeningFactory:async options=>{listeningOptions=options;observe=options.changed;return {isFinished:()=>false,relocate(next){relocated=next;}};},
    });
    Object.assign(steadyState.dictationView,{model:{ready:true},runtime:{ready:true,recordingReady:true},settings:{liveModelId:'model',setupComplete:true},permission:'granted',devices:[{deviceId:'default'}]});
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
