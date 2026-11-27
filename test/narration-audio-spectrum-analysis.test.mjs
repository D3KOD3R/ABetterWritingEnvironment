import assert from "node:assert/strict";
import { analyzeAudio } from "../services/audio/browser/spectrum-analysis.js";
import { playbackFraction } from "../services/audio/browser/audio-visualization.js";
export async function runAudioSpectrumAnalysisTest() {
  assert.equal(playbackFraction(12, 10, 4), .5); assert.equal(playbackFraction(9, 10, 4), -.25);
  // Bin-aligned tones at two rates prove normalization and Nyquist are sample-rate aware.
  for (const [sampleRate, tone] of [[16000,1000], [48000,12000]]) {
    const samples = Float32Array.from({ length: sampleRate }, (_,i) => .5*Math.sin(2*Math.PI*tone*i/sampleRate));
    const out = analyzeAudio({ samples, sampleRate, columns: 40 });
    assert.equal(out.nyquist, sampleRate/2);
    const peak = Math.max(...out.spectrum), index = out.spectrum.indexOf(peak) % out.bins;
    assert.equal(index * out.binHz, tone); assert.ok(Math.abs(peak + 6.0206) < .01);
  }
  const impulse = new Float32Array(16000); impulse[8000] = 1;
  const out = analyzeAudio({ samples: impulse, sampleRate: 16000, startSample: 1234, columns: 100 });
  assert.equal(out.envelope[50*2+1], 1); assert.equal(out.startSample, 1234);
  assert.ok(analyzeAudio({ samples: new Float32Array(16000), sampleRate: 16000 }).spectrum.every(db => db === -100));
  assert.throws(() => analyzeAudio({ samples: new Float32Array(31*16000), sampleRate: 16000 }), /30 s/);
}
