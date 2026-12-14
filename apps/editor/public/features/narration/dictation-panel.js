import { renderAccordionSection } from "../../shared/pinnable-accordion.js";
import { escapeHtml as e } from "../../shared/ui-utils.js";

export function renderNarrationSubpanels(state) {
  return `<nav aria-label="Narration workflow" class="dictation-tabs"><button class="tag-button" data-action="dictation-follow" aria-pressed="${state.narrationSubpanel !== "stt"}">Narration Follow</button><button class="tag-button" data-action="dictation-stt" aria-pressed="${state.narrationSubpanel === "stt"}">STT · Dictation</button>${state.narrationSubpanel === "stt" ? renderDictationTransport(state.dictationView || {}) : ""}</nav>`;
}
export function renderDictationPanel(view = {}, sessions = []) {
  const busy = view.active || view.busy || view.locked;
  return `<section data-dictation-recovery class="dictation-panel"><h4>Recordings and transcript recovery</h4>
    <p>Recordings remain protected. Automatic audio deletion is not enabled.</p>
    <button data-action="dictation-recordings-folder">Open recordings folder</button>
    ${view.finalizationPending ? '<button data-action="dictation-stop" >Retry finalization</button>' : ""}
    ${view.pending ? '<button data-action="dictation-save">Retry session save</button>' : ""}
    <button data-action="dictation-copy">Copy finalized transcript</button>
    <details><summary>Recovered / imported transcript</summary><p>${e((view.events || []).filter(x => x.status === "final").map(x => x.text).join(" "))}</p></details>
    <h4>Transcribe recorded audio</h4><p>Preview only; Copy to retain. Up to 4 minutes / 50 MB. Source files stay unchanged.</p>
    <input type="file" aria-label="Audio to transcribe" accept="audio/*,.wav,.flac,.mp3,.m4a" data-dictation-input="audioFile" ${busy || view.pending || view.finalizationPending || !view.model?.ready ? "disabled" : ""}>
    ${view.importing ? '<button data-action="dictation-cancel-file">Cancel file transcription</button>' : ""}
    ${sessions.map(record => `<article class="dictation-saved"><strong>${e(record.startedAt)}</strong><p>${(record.sampleCount / 16000).toFixed(1)} s · FLAC</p><button data-action="dictation-play" data-session-id="${e(record.id)}">Load recording for playback</button><div data-dictation-playback="${e(record.id)}"></div></article>`).join("")}
  </section>`;
}
export function dictationSetup(view = {}) {
  const inputAvailable = view.devices?.length && (!view.deviceId || view.devices.some(d => d.deviceId === view.deviceId)) && (!view.channels || view.channel < view.channels);
  const validation = view.settings?.microphoneValidation;
  const device = view.devices?.find(d => d.deviceId === (view.deviceId || "default"));
  const microphone = Boolean(inputAvailable && view.permission === "granted" && validation?.version === 1
    && validation.deviceId === (view.deviceId || "") && validation.channel === (view.channel || 0)
    && (!validation.groupId || validation.groupId === device?.groupId));
  const model = view.readiness?.modelReady && ((view.settings?.retentionPolicy || "ram-only") === "ram-only" || view.runtime?.recordingReady);
  const refinement = view.settings?.refinementPreference === "deferred";
  // Project eligibility is always current-project state, never a machine onboarding flag.
  const project = view.readiness?.projectReady === true;
  const stage = !project ? 1 : !microphone ? 2 : !model ? 3 : 4;
  return { stage, project, microphone, model, refinement, ready: Boolean(project && view.readiness?.ready && microphone && model && refinement && !view.active && !view.busy && !view.locked && !view.pending && !view.finalizationPending && !view.settingBusy) };
}
export function renderDictationTransport(view = {}) {
  const owns = view.armed || view.active;
  const retry = view.recovery && !view.busy;
  const ready = dictationSetup(view).ready && !owns && !view.recovery;
  const action = view.testing ? "dictation-stop-test" : retry ? "dictation-save" : owns || view.busy || view.finalizationPending ? "dictation-stop" : !ready || view.setupOpen ? "dictation-setup" : "dictation-record";
  const label = retry ? "Recovery required · Retry" : view.testing ? "Testing input · Stop" : view.importing ? "Transcribing audio…" : view.recording && view.active ? "Recording · Stop" : view.armed && view.active ? `Listening · Stop${view.finalizing ? " · Saving" : ""}` : view.busy || owns ? "Starting / finalizing…" : ready ? "Microphone ready" : "Setup / readiness required";
  const color = view.active && !view.testing ? "is-recording" : view.testing && view.active ? "is-testing" : ready ? "is-ready" : "";
  const message = view.status || (view.readiness?.reasons || []).map(r => r.text).join(" ") || "Complete speech setup in Narration + Voice.";
  return `<div data-dictation-transport><button class="dictation-microphone ${color}" data-action="${action}" title="${e(message)}"><span aria-hidden="true">🎙</span> ${label}</button></div>`;
}
export function renderReadiness(view) {
  if (view.active || view.busy) return `<div data-dictation-readiness role="status"><strong>${view.testing ? "Testing microphone" : view.recording ? "Recording speech" : view.active ? "Listening · microphone on" : "Preparing / finalizing"}</strong><p>Stop capture before editing the manuscript or changing speech configuration.</p></div>`;
  return `<div data-dictation-readiness role="status"><strong>${view.readiness?.modelReady ? "Model Ready" : "Model not ready"} · ${view.readiness?.ready ? "Ready to Record" : "Not ready to record"}</strong>
    ${(view.readiness?.reasons || []).map(r => `<p>${e(r.text)}</p>`).join("")}</div>`;
}
export function renderMicrophone(view) {
  const locked = view.active || view.busy || view.locked || view.pending || view.finalizationPending || view.settingBusy;
  return `<p>Microphone: ${view.active ? (view.testing ? "Testing input" : view.recording ? "Recording speech" : "Listening") : "Off"} · Permission: ${e(view.permission || "unknown")}</p>
    ${view.inputError ? `<p role="alert">${e(view.inputError)}</p>` : ""}
    <div class="dictation-controls"><button data-action="dictation-authorize" ${locked ? "disabled" : ""}>Set up microphone</button>
    <label>Microphone <select data-dictation-input="deviceId" ${locked ? "disabled" : ""}><option value="">System default</option>${(view.devices || []).map(d => `<option value="${e(d.deviceId)}" ${view.deviceId === d.deviceId ? "selected" : ""}>${e(d.label || "Microphone (permission required)")}</option>`).join("")}</select></label>
    <label>Input channel <input data-dictation-input="channel" type="number" min="1" max="${view.channels || 32}" value="${(view.channel || 0) + 1}" ${locked ? "disabled" : ""}></label>
    <button data-action="dictation-test" ${locked ? "disabled" : ""}>Test Input</button>
    <button data-action="dictation-stop-test" ${!view.testing ? "disabled" : ""}>Stop Test</button>
    <label>Level <meter data-dictation-level min="0" max="1" value="${view.inputLevel || 0}"></meter><span data-dictation-clipping>${view.clipping ? "Clipping" : ""}</span></label></div>
    <p data-dictation-test-feedback data-signal="${e(view.testSignal?.state || "insufficient")}" role="status">${e(view.testSignal?.message || (dictationSetup(view).microphone ? "Validated for this microphone and channel." : "Test your microphone with a few seconds of natural speech."))}</p>
    ${locked ? "<p>Stop and finalize capture to change microphone or model.</p>" : ""}`;
}
export function renderDictationModels(view, liveOnly = false) {
  const locked = view.active || view.busy || view.locked || view.pending || view.finalizationPending || view.settingBusy;
  const group = (role) => `<h4>${role === "live" ? "Live Dictation Models — required" : "Refinement Models — optional"}</h4>
    ${role === "refinement" ? "<p>Refinement execution is not available in this checkpoint. Whisper is not needed for live dictation.</p>" : "<p>Moonshine Tiny is the supported lightweight CPU model.</p>"}
    ${(view.models || []).filter(m => m.roles.includes(role)).map(model => `<article class="dictation-model"><strong>${e(model.displayName)}</strong>
    ${(model.capabilities || []).map(capability => `<p>Input: ${e(capability.input)}. ${e(capability.workflow === "live-stt" ? "Live speech-to-text" : capability.workflow === "contextual-text-refinement" ? "Contextual text refinement" : "Secondary audio transcription")}. ${capability.requiresRetainedAudio ? "Requires retained or imported audio; unavailable from RAM-only speech after release." : "No retained audio required."}</p>`).join("")}
    <p>${e(model.description)} · ${e(model.license)} · ${model.artifacts.reduce((n, a) => n + a.bytes, 0).toLocaleString()} bytes</p>
    <p>${model.installed ? (view.settings?.[`${role}ModelId`] === model.id ? (role === "live" && view.model?.ready ? "Ready · Selected" : "Selected") : "Installed") : "Not Installed"} · ${e(model.runtime)} · ${e(model.timing)} timing</p>
    ${model.path ? `<p>Location: ${e(model.path)}</p>` : ""}
    ${model.progress ? `<p>${e(model.progress.state)} · ${model.progress.downloadedBytes.toLocaleString()} downloaded / ${model.progress.verifiedBytes.toLocaleString()} verified bytes · ${e(model.progress.message || "")}</p>` : ""}
    ${!model.installed ? `<button data-action="dictation-install" data-model-id="${e(model.id)}" ${locked || ["downloading", "verifying"].includes(model.progress?.state) ? "disabled" : ""}>${model.progress ? "Retry install" : "Install"}</button><button data-action="dictation-cancel" data-model-id="${e(model.id)}" ${!["downloading", "verifying"].includes(model.progress?.state) ? "disabled" : ""}>Cancel download</button>` : `<button data-action="dictation-select" data-role="${role}" data-model-id="${e(model.id)}" ${locked ? "disabled" : ""}>${view.settings?.[`${role}ModelId`] === model.id ? "Selected for" : "Use for"} ${role} STT</button><button data-action="dictation-unassign" data-model-id="${e(model.id)}" ${locked ? "disabled" : ""}>Unassign</button><button data-action="dictation-remove" data-model-id="${e(model.id)}" ${locked ? "disabled" : ""}>Remove unused model</button>`}
    ${view.consentModel === model.id ? `<div role="alert"><p>Download from ${e(model.sourceUrl)} into ${e(view.modelRoot)}. Files will be verified before installation. No runtime or refinement installation is implied.</p><button data-action="dictation-confirm-install" data-model-id="${e(model.id)}" ${locked ? "disabled" : ""}>Approve download and install</button><button data-action="dictation-dismiss-consent">Cancel</button></div>` : ""}
    <a href="${e(model.licenseUrl)}" target="_blank" rel="noreferrer">Licence</a></article>`).join("")}`;
  if (liveOnly === "refinement") return group("refinement");
  return `${group("live")}${liveOnly ? "" : `<details><summary>Optional refinement models</summary>${group("refinement")}</details>`}`;
}
export function renderDictationSettings(view = {}, surface = "sidebar", sessions = []) {
  const locked = view.active || view.busy || view.locked || view.pending || view.finalizationPending || view.settingBusy;
  const setup = dictationSetup(view);
  const section = (id, title, summary, content) => renderAccordionSection({ id, title, summary, content, state: view.accordion, scope: surface, pinsDisabled: locked, actionPrefix: "dictation-section" });
  return `<section data-dictation-settings="${surface}" class="dictation-settings"><h3>Speech-to-Text</h3>${renderReadiness(view)}
    <p data-dictation-status role="status">${e(view.status || "Stopped")}</p>
    ${view.testing ? '<button data-action="dictation-stop-test">Cancel input test</button>' : view.active || view.busy ? '<button data-action="dictation-stop">Stop microphone</button>' : ""}
    ${view.recovery || view.pending || view.finalizationPending ? '<button data-action="dictation-save">Retry recovery</button>' : ""}
    ${view.testSignal?.passed ? '<p role="status" class="dictation-test-success">✓ Microphone validated for the selected input and channel.</p>' : ""}
    ${!setup.project ? `<div data-dictation-project data-accordion-section="project" class="app-wizard-target"><strong>Project · Save required</strong><p>Save this project as a folder package before recording so protected audio belongs to the project.</p><button data-action="save-project-file-as">Save As…</button></div>` : ""}
    ${section("microphone", "Microphone", setup.microphone ? "Validated · " + (view.devices?.find(d => d.deviceId === view.deviceId)?.label || "System default") : "Input test required", renderMicrophone(view))}
    ${section("live-model", "Live Speech-to-Text Model", view.model?.ready ? "Ready · " + (view.models?.find(m => m.id === view.settings?.liveModelId)?.displayName || "Selected model") : "Select and verify a model", renderDictationModels(view, true) + '<button data-action="dictation-dependencies">Set up speech runtime</button>')}
    ${section("refinement", "Refinement", setup.refinement ? "Deferred · optional" : "Choose a preference", `<p>Refinement is optional; execution is deferred in this version.</p><button data-action="dictation-defer-refinement" ${locked || !setup.microphone || !setup.model ? "disabled" : ""}>${setup.refinement ? "Refinement deferred" : "Defer refinement (recommended)"}</button>${renderDictationModels(view, "refinement")}`)}
    ${section("recording", "Recording and Listening", `${view.settings?.silenceSeconds || 5}s silence · ${view.settings?.retentionPolicy || "ram-only"}`, `<label>End segment after silence (seconds) <input type="number" min="1" max="60" step="1" data-dictation-input="silenceSeconds" value="${view.settings?.silenceSeconds || 5}" ${locked ? "disabled" : ""}></label><small>Microphone stays listening between segments and switches off after 5 minutes without speech.</small><label>Audio retention <select data-dictation-input="retentionPolicy" ${locked ? "disabled" : ""}>${[["ram-only", "RAM-only (default)"], ["until-durable-save", "Until manuscript save - cleanup gated"], ["until-refinement-accepted", "Until refinement accepted and saved - cleanup gated"], ["manual-deletion", "Until manually deleted"]].map(([id,label]) => `<option value="${id}" ${(view.settings?.retentionPolicy || "ram-only") === id ? "selected" : ""}>${label}</option>`).join("")}</select></label><p>RAM-only uses bounded audio memory and creates no audio files. Saved manuscript text remains; unrecognized speech and unsaved text can be lost on failure or crash. Audio cannot be replayed or used for secondary transcription.</p><p>Retained audio uses project disk space and stays in the local package. Temporary policies currently keep protected recordings indefinitely: automatic removal awaits verified text/revision linkage and refinement acceptance. No cleanup occurs under storage pressure.</p><p>Future contextual text refinement will use manuscript and stored context without original audio. Refinement execution is not yet available; selecting a model never enables recording.</p>`)}
    ${section("runtime", "Runtime and Model Storage", view.runtime?.ready && ((view.settings?.retentionPolicy || "ram-only") === "ram-only" || view.runtime?.recordingReady) ? "Speech runtime ready" : "Runtime needs attention", `<p>Model library: ${e(view.modelRoot || "Checking…")}</p><button data-action="dictation-open-folder">Open Model Folder</button><button data-action="dictation-storage-plan" ${locked ? "disabled" : ""}>Choose Storage Location / Preview copy</button>${renderStorageCopy(view, locked)}<p>Runtime: ${e(view.runtime?.ready ? `${view.runtime.source || "Moonshine CPU"} ready` : view.runtime?.message || "Not checked")} · Encoder: ${view.runtime?.recordingReady ? "FLAC ready" : (view.settings?.retentionPolicy || "ram-only") === "ram-only" ? "Not required for RAM-only" : "Unavailable"}</p><button data-action="dictation-refresh" ${locked ? "disabled" : ""}>Check models and runtime</button><button data-action="dictation-dependencies">Set up speech runtime</button>${renderRuntimeSetup(view, locked)}`)}
    ${section("recovery", "Recordings and Transcript Recovery", `${sessions.length} recordings · ${view.pending || view.finalizationPending ? "Recovery required" : (view.settings?.retentionPolicy || "ram-only") === "ram-only" ? "RAM-only" : "Audio protected"}`, renderDictationPanel(view, sessions))}
    <button data-action="dictation-setup" ${locked ? "disabled" : ""}>Reopen Setup</button></section>`;
}
export function renderSetup(view) {
  const setup = dictationSetup(view);
  const downloading = view.models?.some(m => ["downloading", "verifying"].includes(m.progress?.state));
  const status = !setup.project ? "Save this project as a folder package using Save As in the console." : view.testing ? "Speak naturally; the test stops automatically when sustained speech passes" : !setup.microphone ? "Awaiting microphone setup and input test" : !setup.model ? (view.runtimeInstall?.busy ? "Installing speech runtime" : downloading ? "Downloading / verifying speech model" : view.settingBusy ? "Loading and verifying speech model" : "Awaiting a ready Live STT model") : !setup.refinement ? "Choose a refinement preference in the console" : "Ready to record";
  return `<div data-dictation-wizard class="dictation-wizard-shade"><section class="dictation-wizard" role="region" aria-label="STT setup"><h2>Set up Speech-to-Text Dictation</h2><p>Follow the highlighted control in the Narration Console.</p>
    ${setup.ready ? '<button class="dictation-wizard-close" data-action="dictation-finish" aria-label="Finish setup">×</button>' : ""}
    <ol class="dictation-steps">${["Project", "Microphone", "STT Model", "Refinement"].map((name,i) => `<li class="${[setup.project,setup.microphone,setup.model,setup.refinement][i] ? "is-complete" : setup.stage === i+1 ? "is-current" : ""}"><span>${[setup.project,setup.microphone,setup.model,setup.refinement][i] ? "✓" : i+1}</span>${name}${[setup.project,setup.microphone,setup.model,setup.refinement][i] ? `<small>${["Saved","Validated","Ready","Deferred"][i]}</small>` : ""}</li>`).join("")}</ol>
    ${setup.ready ? `<button class="dictation-setup-complete" data-action="dictation-finish">Microphone ready to record — Close setup wizard</button>` : `<p class="dictation-wizard-status" role="status">${e(status)}</p>`}<small>Closing setup leaves the microphone off. Position your cursor in the manuscript, then select the microphone to begin recording.</small>
  </section></div>`;
}
export function renderDictationSidebar(view = {}) {
  return `<section data-dictation-sidebar>${renderDictationSettings(view)}</section>`;
}

export function renderRuntimeSetup(view, locked) {
  const job = view.runtimeInstall, plan = view.dependencyPlan;
  return `${job && job.state !== "idle" ? `<p role="status">Runtime ${e(job.state)} · ${Number(job.downloadedBytes).toLocaleString()} downloaded / ${Number(job.verifiedBytes).toLocaleString()} verified bytes · ${e(job.message)}</p>${job.busy ? '<button data-action="dictation-runtime-cancel">Cancel runtime installation</button>' : ""}` : ""}
    ${plan ? `<div role="region" aria-label="Runtime installation consent"><p>${e(plan.message)}</p><p>Location: ${e(plan.root)}</p>
    <details><summary>Sources, download sizes and licences</summary><ul>${(plan.artifacts || []).map(a => `<li><a href="${e(a.source)}" target="_blank" rel="noreferrer">${e(a.filename)}</a> · ${a.bytes.toLocaleString()} bytes · ${e(a.license)}</li>`).join("")}</ul><p>SoundFile includes libsndfile (LGPL-2.1-or-later). Bundled notices are retained.</p></details>
    ${plan.supported ? `<button data-action="dictation-runtime-install" ${locked ? "disabled" : ""}>Approve download and install private runtime</button>` : '<p>Automatic installation is available on Windows x64 only.</p>'}
    <button data-action="dictation-runtime-dismiss">Cancel</button></div>` : ""}`;
}
export function renderStorageCopy(view, locked) {
  const copy = view.storageCopy;
  if (!copy) return "";
  return `<div role="status"><p>${e(copy.message)}</p>${copy.state ? `<p>${e(copy.state)} · ${Number(copy.copiedBytes || 0).toLocaleString()} / ${Number(copy.bytes || 0).toLocaleString()} bytes</p>` : ""}
    ${copy.stage ? `<p>Staged copy: ${e(copy.stage)}</p>` : ""}
    ${copy.state === "planned" ? `<button data-action="dictation-storage-copy" ${locked ? "disabled" : ""}>Approve staged copy (keep current library)</button>` : ""}
    ${copy.busy ? '<button data-action="dictation-storage-cancel">Cancel library copy</button>' : ""}</div>`;
}
