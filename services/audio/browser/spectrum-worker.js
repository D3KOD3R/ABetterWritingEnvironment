import { analyzeAudio } from "./spectrum-analysis.js";
// One selected window per worker; replacing a window terminates stale work instead of queueing it.
self.onmessage = ({ data }) => {
  try { const result = analyzeAudio(data); self.postMessage({ result }, [result.envelope.buffer, result.spectrum.buffer]); }
  catch (error) { self.postMessage({ error: error.message }); }
};
