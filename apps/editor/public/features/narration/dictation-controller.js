import { createLocalVad } from "../../../../../services/audio/browser/webrtc-vad.js";
import { createMicrophoneValidation } from "../../../../../services/audio/browser/microphone-validation.js";
import { createPinnableAccordion, scrollWizardTarget } from "../../shared/pinnable-accordion.js";
import { startListeningSession } from "../../../../../services/audio/browser/listening-session.js";
import { transcribeAudioFile } from "../../adapters/dictation-file.js";
import { createDictationInputs } from "../../adapters/dictation-inputs.js";
import { dictationReadiness } from "../../shared/dictation-readiness.js";
import { requestDictation } from "../../adapters/dictation-client.js";
import { startDictationCapture } from "../../adapters/dictation-capture.js";
import { renderDictationPanel, renderDictationModels, renderDictationSettings, renderSetup, renderDictationTransport, dictationSetup } from "./dictation-panel.js";

export function createDictationController({ state, persistence, mediaService, render, isFollowActive, request = requestDictation, beginCapture = startDictationCapture, inputFactory = createDictationInputs, log, manuscript, listeningFactory = startListeningSession, vadFactory = createLocalVad }) {
  const view = state.dictationView = { status: "Stopped", events: [], models: [], devices: [], deviceId: "", channel: 0, active: false, busy: false, sampleCount: 0, pending: null };
  let cancelStart = false, captureFailure = "", starting, listening, testOwner;
  let capture, stopping, originalRoot, poll, playbackUrl, lastPhase = "";
  let importOperation, importAbort;
  let readinessSignature = "";
  let testVad, testValidation, testAccepting = false, testDevice;
  const accordion = createPinnableAccordion();
  let guidedTargetChanged = false, guideScrollQueued = false;
  function sections() {
    const setup = dictationSetup(view);
    const stt = state.activePane === "narration" && state.narrationSubpanel === "stt";
    const evidence = view.settings?.microphoneValidation;
    const selectedDevice = view.devices.find(d => d.deviceId === (view.deviceId || "default"));
    const replacedInput = evidence?.groupId && selectedDevice?.groupId && evidence.groupId !== selectedDevice.groupId;
    if (stt && view.settings && (!view.settings.setupComplete || !view.readiness?.projectReady || replacedInput)) view.setupOpen = true;
    const guided = stt && (!view.settings?.setupComplete || view.setupOpen);
    const target = guided ? (view.dependencyPlan || view.runtimeInstall?.busy ? "runtime" : ["project", "microphone", "live-model", "refinement"][setup.stage - 1]) : null;
    guidedTargetChanged = accordion.guide(target) || guidedTargetChanged;
    view.accordion = accordion.snapshot();
  }
  function trace(event, context = {}) { log?.info("dictation", event, event, context); }
  const projectId = () => state.workspace?.project?.id;
  function readiness() {
    view.readiness = dictationReadiness(view, { saved: state.projectFileStorageMode === "desktop-package", scene: state.selectedSceneId, follow: isFollowActive() });
    // Log transitions, not poll/frame traffic; exclude device IDs, paths, audio and transcript bodies.
    const context = { ...view.readiness, storageMode: state.projectFileStorageMode, hasScene: Boolean(state.selectedSceneId), permission: view.permission, deviceCount: view.devices.length, selectedDeviceAvailable: !view.deviceId || view.devices.some(d => d.deviceId === view.deviceId), channel: view.channel, active: view.active, busy: view.busy, locked: view.locked };
    const signature = JSON.stringify(context);
    if (signature !== readinessSignature) { readinessSignature = signature; trace("dictation.readiness.changed", context); }
    return view.readiness;
  }
  const inputs = inputFactory({ changed(input) {
    trace("dictation.input.observed", { permission: input.permission, queriedPermission: input.queriedPermission, deviceCount: input.devices.length, selectedDeviceAvailable: !view.deviceId || input.devices.some(d => d.deviceId === view.deviceId), channels: input.channels });
    Object.assign(view, { devices: input.devices, permission: input.permission, inputError: input.error, channels: input.channels });
    if (view.active && (input.permission === "denied" || (view.deviceId && !input.devices.some(d => d.deviceId === view.deviceId)))) fail(new Error("Microphone disconnected or permission revoked."));
    panel();
  } });
  function panel() {
    readiness(); sections();
    for (const status of document.querySelectorAll("[data-dictation-status]")) status.textContent = view.status;
    const transport = document.querySelector("[data-dictation-transport]");
    if (transport) transport.outerHTML = renderDictationTransport(view);
    else if (state.activePane === "narration" && state.narrationSubpanel === "stt") document.querySelector(".dictation-tabs")?.insertAdjacentHTML("beforeend", renderDictationTransport(view));
    else if (state.activePane === "manuscript") document.querySelector(".scene-editor-context__meta--right")?.insertAdjacentHTML("beforeend", renderDictationTransport(view));
    const wizard = document.querySelector("[data-dictation-wizard]");
    if (wizard) { if (!view.settings?.setupComplete || view.setupOpen) wizard.outerHTML = renderSetup(view); else wizard.remove(); }
    else if (state.activePane === "narration" && state.narrationSubpanel === "stt" && (!view.settings?.setupComplete || view.setupOpen)) document.querySelector(".scene-editor-shell")?.insertAdjacentHTML("beforeend", renderSetup(view));
    const lockedEditor = state.activePane === "narration" && state.narrationSubpanel === "stt" && (!view.settings?.setupComplete || view.setupOpen);
    for (const element of document.querySelectorAll(".scene-editor-masthead, .scene-editor-header, .scene-editor-codeframe, .scene-editor-footer")) element.inert = Boolean(lockedEditor);
    const editor = document.querySelector('textarea[data-edit-field="editor-text"]');
    if (editor && (state.activePane === "manuscript" || state.narrationSubpanel === "stt")) editor.readOnly = Boolean(lockedEditor || manuscript?.isActive());
    function replaceSettings(element, html, outer = false) {
      if (!element) return;
      const scroll = element.closest(".console-dock-scroll"), top = scroll?.scrollTop;
      const players = [...element.querySelectorAll("[data-dictation-playback] audio")].map(audio => ({ id: audio.parentElement.dataset.dictationPlayback, audio }));
      const active = document.activeElement, key = element.contains(active) ? active?.dataset?.dictationInput : null;
      if (outer) { const parent = element.parentElement; element.outerHTML = html; element = parent.querySelector('[data-dictation-settings="user"]'); } else element.innerHTML = html;
      for (const { id, audio } of players) element.querySelector(`[data-dictation-playback="${CSS.escape(id)}"]`)?.append(audio);
      if (key) element.querySelector(`[data-dictation-input="${key}"]`)?.focus({ preventScroll: true });
      if (scroll) scroll.scrollTop = top;
    }
    replaceSettings(document.querySelector("[data-dictation-sidebar]"), renderDictationSettings(view, "sidebar", sessions()));
    replaceSettings(document.querySelector('[data-dictation-settings="user"]'), renderDictationSettings(view, "user", sessions()), true);
    if (guidedTargetChanged && !guideScrollQueued) {
      guideScrollQueued = true;
      // A model/settings completion renders once while locked and again after unlocking.
      // Scroll after both layouts settle, otherwise removing the lock notice hides the header.
      const scroll = () => { guideScrollQueued = false; guidedTargetChanged = false; scrollWizardTarget(document.querySelector("[data-dictation-sidebar]"), view.accordion.target); };
      if (globalThis.requestAnimationFrame) requestAnimationFrame(scroll); else scroll();
    }
  }

  function sessions() { return (state.workspace?.speech?.sessions || []).filter((x) => x.sceneId === state.selectedSceneId && x.projectId === projectId()).slice().reverse(); }
  function update() {
    for (const element of document.querySelectorAll("[data-dictation-status]")) element.textContent = view.status;
    const duration = document.querySelector("[data-dictation-duration]"); if (duration) duration.textContent = (view.sampleCount / 16000).toFixed(2);
  }
  async function refresh() {
    const signature = () => JSON.stringify([view.models, view.settings, view.model, view.runtime, view.locked, view.modelRoot, view.runtimeInstall, view.storageCopy]);
    const before = signature();
    const result = await request("models");
    Object.assign(view, { models: result.models, runtime: result.runtime, model: result.model, locked: result.locked, modelRoot: result.modelRoot, settings: result.settings, runtimeInstall: result.runtimeInstall, storageCopy: result.storageCopy });
    accordion.syncPins(result.settings.pinnedSections);
    view.deviceId = result.settings.deviceId || ""; view.channel = result.settings.channel || 0;
    const details = document.querySelector("[data-dictation-models]");
    if (details) { const open = details.open; details.innerHTML = `<summary>Manage speech models</summary>${renderDictationModels(view)}`; details.open = open; }
    if (!view.active && before !== signature()) panel();
    clearTimeout(poll);
    if (state.activePane === "manuscript" || state.narrationSubpanel === "stt" && state.activePane === "narration" || state.keyboardShortcutSettingsWindowOpen)
      poll = setTimeout(() => { if (!view.active && !view.busy && !view.settingBusy) refresh().catch(fail); else poll = setTimeout(() => refresh().catch(fail), 5000); }, 5000);
  }
  function fail(error) {
    captureFailure = String(error.message || error); trace("dictation.capture.failed", { message: captureFailure });
    view.status = `Recovery required: ${captureFailure}`; view.recovery = true; panel();
    if (view.testing) void stop().catch(() => {});
    else if (listening) listening.fail(error);
  }
  async function devices() { return inputs.refresh(); }
  function level({ level, clipping }) {
    view.inputLevel = level; view.clipping = clipping;
    for (const meter of document.querySelectorAll("[data-dictation-level]")) meter.value = level;
    for (const label of document.querySelectorAll("[data-dictation-clipping]")) label.textContent = clipping ? " Clipping" : "";
  }
  function observe(snapshot) {
    view.capture = snapshot;
    const live = snapshot.lifecycle, pipeline = snapshot.router;
    view.armed = Boolean(live?.armed); view.recording = live?.phase === "recording";
    view.active = snapshot.resources.tracks?.some(t => t.readyState === "live") || false;
    view.finalizing = pipeline?.stages.some(s => ["finalizing", "saving", "acknowledging"].includes(s.stage)) || false;
    view.recovery = Boolean(snapshot.error || pipeline?.error);
    view.busy = !view.armed && !view.recovery && Boolean(pipeline?.queueSegments);
    view.locked = view.armed || Boolean(pipeline?.queueSegments);
    view.pending = view.recovery && pipeline?.stages.some(s => ["saving", "acknowledging"].includes(s.stage));
    view.finalizationPending = view.recovery && !view.pending && Boolean(pipeline?.queueSegments);
    const completed = pipeline?.completed.at(-1);
    view.status = view.recovery ? `Recovery required: ${snapshot.error || pipeline?.error}`
      : view.armed && !view.active ? "Starting microphone…" : view.armed ? (view.recording ? "Recording speech · microphone on" : `Listening · microphone on${view.finalizing ? " · previous segment saving" : ""}`)
      : view.busy ? "Microphone off · finalizing protected segments…"
      : live?.events.at(-1)?.reason === "speech-inactivity-300s" ? "Microphone off after five minutes without speech. Click Record to reactivate."
      : completed?.message ? `Partial speech recovered: ${completed.message}` : completed?.kind === "text-only" ? "Manuscript saved · RAM-only audio released" : completed ? `Saved and verified: ${(completed.sampleCount / 16000).toFixed(2)} s · ${completed.recording.bytes.toLocaleString()} bytes FLAC` : "Microphone off · no speech recording created";
    if (!view.armed && !pipeline?.queueSegments && snapshot.resources.contextState === "closed") manuscript?.finish();
    const phase = JSON.stringify([view.armed, view.recording, view.finalizing, view.recovery, view.active, pipeline?.queueSegments, view.status]);
    // Ordinary controls have no frame telemetry. Replacing them on every sampled snapshot
    // starves clicks/focus during sustained speech; the detached observer owns periodic measurements.
    if (phase !== lastPhase) { lastPhase = phase; panel(); }
  }
  function start(test = false) {
    const operation = beginStart(test); starting = operation;
    return operation.finally(() => { if (starting === operation) starting = null; });
  }
  async function beginStart(test) {
    if (starting || view.active || view.busy || view.locked || view.settingBusy || listening && !listening.isFinished() || isFollowActive()) throw new Error("Stop or recover the current microphone workflow first.");
    if (!test && !(state.activePane === "manuscript" || state.activePane === "narration" && state.narrationSubpanel === "stt")) throw new Error("Open a manuscript authoring viewport first.");
    if (!test && !readiness().ready) throw new Error(readiness().reasons.map(r => r.text).join(" "));
    if (!test && manuscript) { if (!view.settings?.setupComplete || view.setupOpen) throw new Error("Complete speech setup first."); manuscript.begin({ relocate(anchorId) {
      if (!listening || starting || !view.armed) throw new Error("Wait for microphone startup or finish stopping before moving the dictation cursor.");
      listening.relocate({ projectId: projectId(), sceneId: state.selectedSceneId, activeProjectRoot: state.projectFilePath, anchorId });
    }, onError: fail }); }
    cancelStart = false; captureFailure = ""; view.recovery = false; view.testing = test; view.busy = true; view.status = "Starting microphone…"; panel();
    originalRoot = state.projectFilePath; view.events = []; view.sampleCount = 0;
    try {
      if (test) {
        view.testSignal = null;
        testVad = await vadFactory(); testValidation = createMicrophoneValidation(testVad);
        testDevice = { version: 1, deviceId: view.deviceId, channel: view.channel };
        testOwner = await request("arm", { kind: "input-test" });
        testAccepting = !cancelStart;
        capture = await beginCapture({ deviceId: view.deviceId, channel: view.channel, onLevel: level, onFailure: fail, onDiagnostic: trace,
          onFrame({ pcm }) {
            if (!testAccepting || captureFailure) return;
            try {
              view.testSignal = testValidation.feed(pcm);
              for (const label of document.querySelectorAll("[data-dictation-test-feedback]")) { label.textContent = view.testSignal.message; label.dataset.signal = view.testSignal.state; }
              if (view.testSignal.passed) {
                testAccepting = false;
                // Stop waits for late startup and physical release before writing validation.
                queueMicrotask(() => { void stop(true).catch(fail); });
              }
            } catch (error) { fail(error); }
          }, onResources(resources) { view.testResources = resources; } });
        view.active = !captureFailure; if (!captureFailure) view.status = "Testing input · microphone on · no recording";
      } else {
        listening = await listeningFactory({ destination: { projectId: projectId(), sceneId: state.selectedSceneId, activeProjectRoot: originalRoot, anchorId: 0 },
          silenceSeconds: view.settings?.silenceSeconds || 5, deviceId: view.deviceId, channel: view.channel, retentionPolicy: view.settings?.retentionPolicy || "ram-only",
          request, captureFactory: beginCapture, onLevel: level, log: trace, changed: observe,
          insert(events, meta) { view.events = events; manuscript?.apply(events, meta); },
          // Retained capture keeps its existing autosave/publication ordering: a failed
          // text save must not prevent protected audio from reaching its package first.
          saveText: (view.settings?.retentionPolicy || "ram-only") === "ram-only"
            ? meta => persistence.saveDictationText(meta.destination, originalRoot) : undefined,
          async save(record, meta, kind) {
            if (kind === "text-only") await persistence.saveDictationText(meta.destination, originalRoot);
            else await persistence.saveDictationSession(record, originalRoot);
            trace("dictation.session.saved", { kind, sampleCount: record.sampleCount, bytes: record.recording?.bytes || 0 });
          },
        });
      }
      if (!captureFailure) inputs.captureGranted?.();
      await devices(); view.busy = false;
      if (cancelStart) { if (test) await capture?.stop(); else await listening.stop(); }
      panel();
    } catch (error) {
      testAccepting = false; await capture?.stop(); capture = null; testVad?.dispose(); testVad = null; testValidation = null; view.testing = false;
      if (testOwner) { await request("disarm", testOwner).catch(() => {}); testOwner = null; }
      manuscript?.finish(); view.active = false; view.busy = false; throw error;
    }
  }
  async function savePending() {
    if (!listening) return;
    await listening.retry(); observe(listening.snapshot());
  }
  async function stop(acceptedTest = false) {
    testAccepting = false;
    if (importOperation) { importAbort.abort(); await importOperation; return; }
    if (starting) { cancelStart = true; try { await starting; } catch {} }
    if (stopping) return stopping;
    stopping = (async () => {
      if (view.testing || testOwner) {
        await capture?.stop(); capture = null; view.active = false; testVad?.dispose(); testVad = null; testValidation = null;
        if (testOwner) { await request("disarm", testOwner); testOwner = null; }
        view.testing = false; view.locked = false; view.busy = false;
        if (acceptedTest && view.testSignal?.passed && !captureFailure) {
          const selected = view.devices.find(d => d.deviceId === (testDevice.deviceId || "default"));
          // Device grouping detects replacement of the OS default input on later discovery.
          await request("settings", { microphoneValidation: { ...testDevice, groupId: selected?.groupId || "" }, setupStage: Math.max(2, view.settings?.setupStage || 1) });
          view.status = "Microphone validated · input test stopped · microphone off";
          await refresh();
        } else {
          view.testSignal = null;
          view.status = captureFailure ? `Recovery required: ${captureFailure} - microphone off` : "Input test cancelled · microphone off. Retry when ready.";
        }
      } else if (listening) {
        if (view.recovery) await listening.retry(); else await listening.stop();
        observe(listening.snapshot());
      }
      view.busy = false; panel();
    })().finally(() => { stopping = null; });
    return stopping;
  }
  async function handle(action, target) {
    try {
      trace("dictation.action", { action });
      if (action === "dictation-section-toggle") { accordion.toggle(target.dataset.sectionId); view.accordion = accordion.snapshot(); panel(); }
      else if (action === "dictation-section-pin") {
        if (view.active || view.busy || view.locked || view.settingBusy) throw new Error("Stop capture before changing saved pin preferences.");
        const before = accordion.snapshot().pins;
        view.settingBusy = true;
        const pinnedSections = accordion.pin(target.dataset.sectionId); panel();
        try { await request("settings", { pinnedSections }); await refresh(); }
        catch (error) { accordion.syncPins(before); throw error; }
        finally { view.settingBusy = false; panel(); }
      }
      else if (action === "dictation-recordings-folder") {
        if (state.projectFileStorageMode !== "desktop-package") throw new Error("Open or save a folder project first.");
        await request("recordings-folder", { activeProjectRoot: state.projectFilePath, projectId: projectId() });
      }
      else if (action === "dictation-cancel-file") importAbort?.abort();
      else if (action === "dictation-authorize") {
        if (view.active || view.busy || view.locked) throw new Error("Stop capture before setting up an input.");
        await inputs.authorize(view.deviceId); panel();
      }
      else if (action === "dictation-manage-models") {
        accordion.toggle("live-model"); panel();
      }
      else if (action === "dictation-defer-refinement") { if (!dictationSetup(view).microphone || !dictationSetup(view).model) throw new Error("Complete microphone and Live STT setup first."); await request("settings", { setupStage: 3, refinementPreference: "deferred" }); await refresh(); panel(); }
      else if (action === "dictation-setup") { view.setupOpen = true; state.consoleDockCollapsed = false; state.activePane = "narration"; state.narrationSubpanel = "stt"; state.consoleDockCollapsed = false; render(); await devices(); await refresh(); }
      else if (action === "dictation-finish") {
        if (!dictationSetup(view).ready) throw new Error("Complete project saving, microphone, live model and refinement preference first.");
        await request("settings", { setupComplete: true, setupStage: 3 }); view.setupOpen = false; await refresh(); render();
      }
      else if (action === "dictation-dependencies") { view.dependencyPlan = await request("dependency-plan"); accordion.toggle("runtime"); panel(); }
      else if (action === "dictation-runtime-install") {
        if (!view.dependencyPlan?.supported) throw new Error("Review the supported runtime before installing.");
        await request("runtime-install", { consent: true }); view.dependencyPlan = null; await refresh();
      }
      else if (action === "dictation-runtime-dismiss") { view.dependencyPlan = null; panel(); }
      else if (action === "dictation-runtime-cancel") { await request("runtime-cancel"); await refresh(); }
      else if (action === "dictation-storage-copy") {
        await request("storage-copy", { id: view.storageCopy?.id, consent: true }); await refresh();
      }
      else if (action === "dictation-storage-cancel") { await request("storage-cancel"); await refresh(); }
      else if (action === "dictation-open-folder") await request("open-folder");
      else if (action === "dictation-storage-plan") { view.storageCopy = await request("storage-plan"); panel(); }
      else if (action === "dictation-install") { view.consentModel = target.dataset.modelId; view.manageOpen = true; panel(); }
      else if (action === "dictation-dismiss-consent") { view.consentModel = null; panel(); }
      else if (action === "dictation-confirm-install") {
        if (view.consentModel !== target.dataset.modelId) throw new Error("Review this model's download first.");
        const modelId = view.consentModel; view.consentModel = null;
        await request(view.models.find(m => m.id === modelId)?.progress ? "retry" : "install", { modelId, consent: true }); await refresh();
      }
      else if (action === "dictation-stt") { await stop(); state.narrationSubpanel = "stt"; state.consoleDockCollapsed = false; render(); await devices(); await refresh(); }
      else if (action === "dictation-follow") { await stop(); state.narrationSubpanel = "follow"; render(); }
      else if (action === "dictation-record") { readiness(); if (!dictationSetup(view).ready || view.setupOpen) await handle("dictation-setup"); else await start(); }
      else if (action === "dictation-test") await start(true);
      else if (action === "dictation-stop" || action === "dictation-stop-test") await stop();
      else if (action === "dictation-save") await savePending();
      else if (action === "dictation-devices") await devices();
      else if (action === "dictation-refresh") await refresh();
      else if (action === "dictation-copy") await navigator.clipboard.writeText(view.events.filter((x) => x.status === "final").map((x) => x.text).join(" "));
      else if (action === "dictation-play") {
        const record = sessions().find((x) => x.id === target.dataset.sessionId);
        const media = await mediaService.loadMediaBlob({ filePath: record.recording.projectRelativePath, mediaMimeType: "audio/flac" });
        if (playbackUrl) URL.revokeObjectURL(playbackUrl); playbackUrl = URL.createObjectURL(media.blob);
        const slot = document.querySelector(`[data-dictation-playback="${CSS.escape(record.id)}"]`);
        const audio = document.createElement("audio"); audio.controls = true; audio.src = playbackUrl; slot.replaceChildren(audio); await audio.play();
      } else {
        const modelId = target.dataset.modelId;
        if (action === "dictation-select") {
          if (view.settingBusy) throw new Error("Wait for the current configuration change.");
          view.settingBusy = true; view.model = { ready: false, message: "Loading and verifying selected model…" }; panel();
          try { await request("settings", { [`${target.dataset.role}ModelId`]: modelId }); await refresh(); }
          finally { view.settingBusy = false; panel(); }
        }
        else if (action === "dictation-unassign") await request("settings", Object.fromEntries(["liveModelId", "refinementModelId"].filter((key) => view.settings[key] === modelId).map((key) => [key, ""])));
        else await request(action.slice("dictation-".length) === "install" && view.models.find((m) => m.id === modelId)?.progress ? "retry" : action.slice("dictation-".length), { modelId });
        view.manageOpen = true; await refresh();
      }
    } catch (error) { trace("dictation.action.failed", { action, message: error.message }); view.status = `Failed: ${error.message}`; panel(); }
  }
  async function change(target) {
    if (view.active || view.busy || view.locked || view.pending || view.finalizationPending || view.settingBusy) { panel(); throw new Error("Stop and finalize capture before changing settings."); }
    const key = target.dataset.dictationInput;
    if (key === "audioFile") {
      const file = target.files?.[0]; if (!file) return;
      if (isFollowActive()) throw new Error("Stop Narration Follow before transcribing a file.");
      view.importing = true; view.busy = true; view.events = []; view.sampleCount = 0;
      importAbort = new AbortController();
      importOperation = (async () => {
        try {
          await transcribeAudioFile(file, { request, signal: importAbort.signal, progress(result) { if (result.events) view.events = result.events; if (result.sampleCount !== undefined) view.sampleCount = result.sampleCount; view.status = result.message || "Finalizing imported audio…"; update(); } });
          view.status = "Audio transcription complete · preview only. Copy the transcript to keep it.";
        } catch (error) { view.status = importAbort.signal.aborted ? "Audio transcription cancelled · partial preview retained." : `Audio transcription failed: ${error.message}`; trace("dictation.file.failed", { message: view.status }); }
        finally { view.importing = false; view.busy = false; importOperation = null; panel(); }
      })();
      panel(); await importOperation; return;
    }
    if (!["deviceId", "channel", "silenceSeconds", "retentionPolicy"].includes(key)) return;
    view.settingBusy = true;
    try {
      const value = key === "channel" ? Number(target.value) - 1 : key === "silenceSeconds" ? Number(target.value) : target.value;
      // The host invalidates device-specific evidence even for previously completed onboarding.
      await request("settings", { [key]: value, ...(["deviceId", "channel"].includes(key) ? { setupStage: 1 } : {}) });
      if (["deviceId", "channel"].includes(key)) view.testSignal = null;
      if (key === "deviceId") { view.channels = null; inputs.state.channels = null; }
      await refresh();
    } finally { view.settingBusy = false; panel(); }
  }
  window.addEventListener("beforeunload", (event) => { if (view.active || view.busy || view.pending || listening && !listening.isFinished()) { event.preventDefault(); event.returnValue = "Stop and save Dictation before closing."; } });
  return { handle, change, stop, stopTest: async () => { if (view.testing) await stop(); }, refresh: async () => { try { await devices(); await refresh(); } catch (error) { fail(error); } }, renderSettings: () => { readiness(); sections(); return renderDictationSettings(view, "user"); }, renderSidebar: () => { readiness(); sections(); return `<section data-dictation-sidebar>${renderDictationSettings(view, "sidebar", sessions())}</section>`; }, isActive: () => Boolean(view.active || view.busy || listening && !listening.isFinished()), syncContext() { readiness(); queueMicrotask(panel); if (view.importing && (!(state.activePane === "manuscript" || state.activePane === "narration" && state.narrationSubpanel === "stt"))) void stop().catch(fail); if (view.testing && state.activePane !== "narration" && !state.keyboardShortcutSettingsWindowOpen) void stop().catch(fail); if (listening && !listening.isFinished() && (projectId() !== listening.snapshot().lifecycle?.destination.projectId || state.selectedSceneId !== listening.snapshot().lifecycle?.destination.sceneId || !(state.activePane === "manuscript" || state.activePane === "narration" && state.narrationSubpanel === "stt"))) void stop().catch(fail); } };
}
