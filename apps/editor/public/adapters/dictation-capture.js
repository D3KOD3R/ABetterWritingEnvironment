// One microphone stream feeds both inference and retained PCM. Backpressure stops visibly rather than dropping speech.
export async function startDictationCapture({ deviceId = "", channel = 0, onFrame, onLevel, onFailure, onResources = () => {}, onDiagnostic = () => {}, mediaDevices = navigator.mediaDevices }) {
  if (!mediaDevices?.getUserMedia || !globalThis.AudioWorkletNode) throw new Error("AudioWorklet microphone capture is unavailable.");
  let stream, context, source, node, stopped = false, resolveStop, stopping;
  let disconnected = false, portClosed = false;
  const resources = () => ({ tracks: (stream?.getTracks() || []).map(t => ({ kind: t.kind, readyState: t.readyState, muted: t.muted })), contextState: context?.state || "absent", audioContextTimeSeconds: context?.currentTime, sourceSampleRate: context?.sampleRate, graphDisconnected: disconnected, workletPortClosed: portClosed, wakeAssertion: "none acquired by this capture service" });
  const released = async () => {
    source?.disconnect(); node?.disconnect(); disconnected = true;
    stream?.getTracks().forEach((track) => track.stop());
    node?.port.close(); portClosed = true;
    if (context && context.state !== "closed") await context.close();
    onResources(resources());
  };
  try {
    stream = await mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), channelCount: { ideal: channel + 1 }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const settings = stream.getAudioTracks()[0]?.getSettings?.() || {};
    onDiagnostic("dictation.capture.negotiated", { requestedChannel: channel, requestedChannelCount: channel + 1, channelCount: settings.channelCount, sampleRate: settings.sampleRate, echoCancellation: settings.echoCancellation });
    context = new AudioContext();
    if (context.sampleRate < 16000) throw new Error("This input sample rate is below 16 kHz.");
    await context.audioWorklet.addModule(new URL("./dictation-pcm-worklet.js", import.meta.url));
    node = new AudioWorkletNode(context, "abe-dictation-pcm", { processorOptions: { channel }, numberOfInputs: 1, numberOfOutputs: 1 });
    node.port.onmessage = ({ data }) => {
      if (data.inputChannels !== undefined) { onDiagnostic("dictation.capture.worklet-channels", { inputChannels: data.inputChannels, selectedChannel: data.selectedChannel }); return; }
      if (data.stopped) { resolveStop?.(); return; }
      if (data.error) { onDiagnostic("dictation.capture.worklet-error", { message: data.error, requestedChannel: channel }); onFailure(new Error(data.error)); return; }
      if (data.level !== undefined) onLevel(data);
      else if (data.pcm) { try { onFrame(data); } finally { node.port.postMessage("ack"); } }
    };
    const track = stream.getAudioTracks()[0];
    track.addEventListener("ended", () => { if (!stopped) onFailure(new Error("Microphone disconnected.")); });
    source = context.createMediaStreamSource(stream); source.connect(node); node.connect(context.destination);
    await context.resume();
    onResources(resources());
    return {
      device: { label: track.label, ...track.getSettings() },
      resources,
      async stop() {
        if (stopping) return stopping;
        stopped = true;
        // All callers await the same physical release acknowledgement, including concurrent navigation.
        stopping = (async () => {
          try { await new Promise((resolve) => { const timer = setTimeout(resolve, 1000); resolveStop = () => { clearTimeout(timer); resolve(); }; node.port.postMessage("stop"); }); }
          finally { await released(); }
        })();
        return stopping;
      },
    };
  } catch (error) { onDiagnostic("dictation.capture.start-failed", { name: error.name, message: error.message, requestedChannel: channel }); await released(); throw error; }
}
