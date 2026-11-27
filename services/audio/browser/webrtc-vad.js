// Bundled, independent WebRTC classifier. It reports decisions, never recording commands.
export const VAD_ID = "libfvad-wasm-2.0.7/mode-2/20ms";
export const VAD_SHA256 = "3fadafc9c5c1c3117d0178ae631484c6dabc72e0f8742b95c370cd39f46cf171";
export async function createLocalVad(binary) {
  binary ||= await (await fetch(new URL("./vendor/libfvad.wasm", import.meta.url))).arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", binary))].map(x => x.toString(16).padStart(2, "0")).join("");
  if (digest !== VAD_SHA256) throw new Error("Local VAD integrity verification failed.");
  const { instance } = await WebAssembly.instantiate(binary);
  let lib = instance.exports;
  const handle = lib.fvad_new(), pointer = lib.malloc(640);
  if (!handle || !pointer || lib.fvad_set_mode(handle, 2) || lib.fvad_set_sample_rate(handle, 16000)) throw new Error("Local VAD initialization failed.");
  let disposed = false, noiseRms = 0;
  return {
    id: VAD_ID,
    classify(pcm) {
      if (disposed || pcm.length !== 320) throw new Error("VAD requires an active 20 ms / 16 kHz frame.");
      new Int16Array(lib.memory.buffer, pointer, 320).set(pcm);
      const result = lib.fvad_process(handle, pointer, 320);
      if (result < 0) throw new Error("Local VAD rejected the frame.");
      let sum = 0, peak = 0;
      for (const value of pcm) { const amplitude = value / 32768; sum += amplitude * amplitude; peak = Math.max(peak, Math.abs(amplitude)); }
      const rms = Math.sqrt(sum / pcm.length);
      if (!result) noiseRms = noiseRms ? noiseRms * .98 + rms * .02 : rms;
      return { speech: result === 1, probability: null, rms, peak, noiseRms, classifier: VAD_ID };
    },
    snapshot: () => ({ classifier: VAD_ID, wasmMemoryBytes: lib?.memory.buffer.byteLength || 0, probabilityAvailable: false, disposed }),
    // Drop the allocation reference as well as the native classifier. GC/RSS reclamation is browser-owned.
    dispose() { if (!disposed) { lib.free(pointer); lib.fvad_free(handle); lib = null; disposed = true; } },
  };
}
