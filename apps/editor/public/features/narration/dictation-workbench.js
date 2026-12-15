import { drawAudioAnalysis, playbackFraction, decodeAudioForAnalysis } from "../../../../../services/audio/browser/audio-visualization.js";
const $ = id => document.getElementById(id);
const bridge = window.opener?.__ABE_VTT_OBSERVER__;
let snapshot, inventory, baseline, selected, decoded, objectUrl, worker, animation, analysis, rangeStart = 0, rangeLength = 30, disposed = false, lastLibrary = "", loadEpoch = 0;
const player = $("player");
const showError = error => { $("error").textContent = error?.message || String(error || ""); };
const text = (id, value) => { $(id).textContent = value; };
function refreshObservation() {
  if (disposed) return;
  try {
    if (!bridge || window.opener.closed) throw new Error("Open this workbench from the editor’s Version: Test developer menu. The originating editor must remain open.");
    snapshot = bridge.snapshot();
    text("identity", `${snapshot.provenance} · project ${snapshot.projectId || "not saved"} · RUN ${snapshot.run?.runId || "none"}`);
    const c = snapshot.capture, l = c?.lifecycle, q = c?.router;
    text("telemetry", JSON.stringify({ phase: l?.phase || "off / no observed epoch", physicalTracks: c?.resources?.tracks || [], audioContext: c?.resources?.contextState || "unavailable", captureEpoch: l?.epoch,
      inactivitySeconds: l && l.inactivityMs/1000, silenceSeconds: l?.silenceSeconds || snapshot.settings.silenceSeconds, shutdownRemainingSeconds: l && Math.max(0,(l.shutdownMs-l.inactivityMs)/1000),
      ring: l?.ring, pipeline: q && { ...q, completed: q.completed.map(r => ({ id:r.id, startSample:r.startSample, endSample:r.endSample, sampleCount:r.sampleCount, kind:r.kind, finalizationMs:r.finalizationMs, resources:r.resources, saved:r.saved })) },
      vad: l?.vad, classifier: c?.vad, confirmation: `${l?.confirmationFrames || 8} consecutive 20 ms speech decisions; no amplitude gate; no probability provided`, resources: c?.resources, releaseLatencyMs: c?.releaseLatencyMs,
      engineResources: c?.engineResources, engineResourceScope: "PCM/codec counters; host RSS excludes model process; recognition CPU is cumulative per model process including load; unavailable when adapter does not expose it", acceptedTransportCalls: c?.transportCalls, cumulativeTransportMs: c?.transportMs, insertionTiming: c?.textTiming, traceItemsEvicted: l?.traceDropped, rendererHeapBytes: performance.memory?.usedJSHeapSize ?? "Unavailable", heapScope: "This observer renderer, includes browser bookkeeping; not process RSS", OS_CPU_RAM_power: "Unavailable; no sleep outcome inferred", error: c?.error || "",
    }, null, 2));
    text("events", JSON.stringify(l?.events?.map(e => ({ type:e.type, at:e.at, sample:e.sample, reason:e.reason, segment:e.segment && { id:e.segment.id, start:e.segment.startSample, end:e.segment.endSample } })) || [], null, 2));
    const signature = JSON.stringify([snapshot.records.map(r=>r.id), inventory?.measuredAt, q?.completed.map(r => r.id)]);
    if (signature !== lastLibrary) { lastLibrary = signature; renderLibrary(); }
    if (analysis && selected) drawMarkers();
  } catch (error) { showError(error); }
}
function renderLibrary() {
  $("library").replaceChildren();
  for (const record of snapshot.records) {
    const file = inventory?.files.find(f => f.projectRelativePath === record.recording?.projectRelativePath), button = document.createElement("button");
    button.textContent = `${record.startedAt}\n${(record.sampleCount/record.sampleRate).toFixed(3)} s · ${record.sampleCount} samples\n${file ? `${file.bytes} disk bytes` : inventory ? "MISSING from measured inventory" : "Disk not measured"}\n${record.status} · ${record.retention}\n${record.id}`;
    button.setAttribute("aria-pressed", String(selected?.record.id === record.id)); button.onclick = () => load(record.id).catch(showError); $("library").append(button);
  }
  const textSegments = snapshot.capture?.router?.completed.filter(r => r.kind === "text-only") || [];
  for (const segment of textSegments) {
    const row = document.createElement("p");
    row.textContent = `${segment.id}: ${(segment.sampleCount / 16000).toFixed(3)} s; text saved; RAM-only: no audio asset expected`;
    $("library").append(row);
  }
  if (!snapshot.records.length && !textSegments.length) text("library", "No recordings or completed text-only segments observed.");
}
async function refreshDisk() {
  inventory = await bridge.inventory(); baseline ||= inventory;
  text("location", inventory.folder);
  text("disk", `${inventory.fileCount} files · ${inventory.bytes} bytes · Δ ${inventory.fileCount-baseline.fileCount} files / ${inventory.bytes-baseline.bytes} bytes since first refresh. ${inventory.truncated ? "Partial inventory (entry limit). " : ""}${inventory.scope}. Measured ${inventory.measuredAt}.`);
  lastLibrary = ""; refreshObservation();
}
async function load(id) {
  const epoch = ++loadEpoch;
  showError(""); player.pause(); worker?.terminate(); analysis = null; decoded = null;
  const loaded = await bridge.load(id);
  // Offline decode at the registered rate preserves sample identity; hardware output resampling is playback-only.
  const buffer = await decodeAudioForAnalysis(loaded.blob, loaded.record);
  if (disposed || epoch !== loadEpoch) return;
  if (buffer.length !== loaded.record.sampleCount || buffer.sampleRate !== loaded.record.sampleRate) throw new Error("Decoded recording sample count/rate does not match its verified registration.");
  selected = loaded; decoded = buffer;
  if (objectUrl) URL.revokeObjectURL(objectUrl); objectUrl = URL.createObjectURL(loaded.blob); player.src = objectUrl;
  text("asset", `SHA-256 verified ${loaded.sha256} · ${loaded.blob.size} bytes · ${buffer.length} samples / ${buffer.sampleRate} Hz · ${buffer.duration.toFixed(6)} s · ${loaded.record.modelId} / ${loaded.record.runtimeVersion} · resampling ${loaded.record.resampling}`);
  $("range-start").value = "0"; analyze(); renderLibrary();
}
function analyze() {
  if (!decoded) return;
  rangeStart = Math.max(0, Math.min(Number($("range-start").value) || 0, decoded.duration));
  rangeLength = Math.min(Number($("range-length").value), decoded.duration-rangeStart);
  if (rangeLength <= 0) throw new Error("Select a range before the end of the file.");
  worker?.terminate();
  worker = new Worker(new URL("../../../../../services/audio/browser/spectrum-worker.js", import.meta.url), { type:"module" });
  const startSample = Math.floor(rangeStart*decoded.sampleRate), samples = decoded.getChannelData(0).slice(startSample, startSample+Math.floor(rangeLength*decoded.sampleRate));
  rangeStart = startSample/decoded.sampleRate; rangeLength = samples.length/decoded.sampleRate;
  const started = performance.now();
  worker.onmessage = ({ data }) => { if (data.error) return showError(data.error); analysis = data.result; draw(); text("analysis", `Hann ${analysis.fftSize} / hop ${analysis.hop}; ${analysis.sampleRate} Hz; Nyquist ${analysis.nyquist} Hz; ${analysis.binHz} Hz/bin. −100 → 0 dBFS (relative digital amplitude). Worker ${Math.round(performance.now()-started)} ms incl. startup; ${(analysis.spectrum.byteLength+analysis.envelope.byteLength).toLocaleString()} result bytes. ${analysis.normalization}.`); worker.terminate(); worker = null; };
  worker.onerror = event => showError(event.message);
  worker.postMessage({ samples, sampleRate:decoded.sampleRate, startSample, columns:600 }, [samples.buffer]);
}
function draw() {
  if (!analysis) return;
  drawAudioAnalysis({ wave: $("wave"), spectrum: $("spectrum"), analysis, rangeStart, rangeLength });
  drawMarkers(); positionPlayhead();
}
function drawMarkers() {
  const m = $("markers").getContext("2d"); m.fillStyle="#08131e"; m.fillRect(0,0,1000,105); m.font="12px monospace";
  const live = snapshot.capture?.lifecycle;
  const segment = snapshot.capture?.router?.completed.find(r=>r.id===selected.record.id);
  const xFor = sample => ((sample-(segment?.startSample || 0))/decoded.sampleRate-rangeStart)*1000/rangeLength;
  if (segment && live?.epoch === selected.record.captureEpoch) {
    const marks = [[segment.startSample,segment.preRollSamples ? "pre-roll / file start" : "rollover / no new onset"],[segment.estimatedOnsetSample,"estimated onset"],[segment.confirmationSample,"VAD confirmed"],[segment.lastSpeechSample,"last confirmed speech"],[segment.endSample,"segment close"]].filter(([sample]) => Number.isFinite(sample));
    for (const [sample,label] of marks) { const x=xFor(sample); if(x<0||x>1000)continue; m.strokeStyle="#ffd385"; m.beginPath();m.moveTo(x,0);m.lineTo(x,105);m.stroke();m.fillStyle="#ffd385";m.fillText(label,Math.min(840,x+4),18+marks.findIndex(v=>v[0]===sample)*16); }
    for (const d of live.decisions) { const x=xFor(d.sample); if(x<0||x>1000)continue; m.fillStyle=d.validSpeech?"#6ee0aa":"#546d81";m.fillRect(x,80,4,d.validSpeech?18:5); }
    text("trace", `Original production metadata: global samples ${segment.startSample}–${segment.endSample}; pre-roll ${segment.preRollSamples} samples; ${segment.reason}. Decisions sampled every 200 ms, last 60 s only; ${live.traceDropped} old trace items evicted. Missing historical decisions are not reconstructed. Idle gaps between files are unrecorded.`);
  } else { m.fillStyle="#b5c9d9";m.fillText("Original capture trace unavailable — decoded waveform/spectrum only",10,45);text("trace","Retrospective file analysis. No original VAD or onset trace available for this file; no speech probability or word timestamp inferred."); }
  positionPlayhead();
}
function positionPlayhead() {
  const fraction=playbackFraction(player.currentTime,rangeStart,rangeLength);
  $("playhead").style.display=analysis&&fraction>=0&&fraction<=1?"block":"none"; $("playhead").style.left=`${fraction*100}%`;
}
function animate() {
  if(disposed||player.paused)return;
  if(decoded && (player.currentTime>rangeStart+rangeLength || player.currentTime<rangeStart)) { $("range-start").value=String(player.currentTime); analyze(); }
  positionPlayhead();animation=requestAnimationFrame(animate);
}
for(const id of ["wave","spectrum","markers"]) {
  $(id).onclick=event=>{if(decoded)player.currentTime=rangeStart+(event.offsetX/$(id).clientWidth)*rangeLength;};
  $(id).onmousemove=event=>{if(analysis)text("readout",`${(rangeStart+event.offsetX/$(id).clientWidth*rangeLength).toFixed(4)} s · local sample ${Math.round((rangeStart+event.offsetX/$(id).clientWidth*rangeLength)*analysis.sampleRate)}${id==="spectrum"?` · ${(analysis.nyquist*(1-event.offsetY/$(id).clientHeight)).toFixed(0)} Hz`:""}`);};
}
player.onplay=()=>{cancelAnimationFrame(animation);animate();};player.onpause=()=>cancelAnimationFrame(animation);player.onseeked=()=>{if(decoded&&(player.currentTime<rangeStart||player.currentTime>rangeStart+rangeLength)){ $("range-start").value=String(Math.min(player.currentTime,decoded.duration-.001));analyze();}positionPlayhead();};
$("folder").onclick=()=>bridge.openFolder().catch(showError);$("refresh").onclick=()=>refreshDisk().catch(showError);$("analyze").onclick=()=>{try{analyze();}catch(error){showError(error);}};
// Text-only evidence is not playback acceptance; keep its caller-owned CASEs distinct.
const caseIds=["WP05-RAM-ONLY","WP05-RETAINED-AUDIO","WP05-CONTINUOUS-ROLLOVER","WP05-SILENCE-SEGMENTS",...Array.from({length:15},(_,i)=>`ASD-T${String(i+1).padStart(2,"0")}`),...Array.from({length:12},(_,i)=>`WB-T${String(i+1).padStart(2,"0")}`)];
function renderCases(cases=[]) {
  $("cases").replaceChildren();for(const id of caseIds){const value=cases.find(c=>c.id===id),row=document.createElement("div");row.className="case";row.textContent=`${id} · ${value?.status || "Not run"}${value?` · ${value.observed || "No observation supplied"} | Expected: ${value.expected || "Not supplied"} | Preconditions: ${value.preconditions || "Not supplied"} | Evidence: ${value.evidence || "Not supplied"}`:""}`;$("cases").append(row);}
}
$("evidence").onchange=async event=>{try{const file=event.target.files[0];if(!file||file.size>2_000_000)throw new Error("Select a CASE JSON summary smaller than 2 MB.");const report=JSON.parse(await file.text());if(report.schemaVersion!==1||!Array.isArray(report.cases)||report.cases.length>100||report.cases.some(c=>!caseIds.includes(c.id)||!["Not run","Running","Pass","Fail","Blocked","Inconclusive"].includes(c.status)))throw new Error("Unsupported CASE summary contract.");text("evidence-identity",`Imported local caller evidence · ${report.runId || "RUN unavailable"} · ${report.sourceCommit || "source unavailable"} · ${report.inputMode || "input not attested"} · ${report.timestamp || "time unavailable"}`);renderCases(report.cases);}catch(error){showError(error);}};
function dispose(){disposed=true;clearInterval(timer);cancelAnimationFrame(animation);worker?.terminate();player.pause();player.removeAttribute("src");player.load();if(objectUrl)URL.revokeObjectURL(objectUrl);decoded=null;analysis=null;}
window.addEventListener("pagehide",dispose);renderCases();refreshObservation();const timer=setInterval(refreshObservation,500);if(bridge)void refreshDisk().catch(showError);
