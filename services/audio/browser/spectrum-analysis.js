// Generic decoded-audio analysis: no capture ownership, model, VTT clock, or fixed sample rate.
// Hann STFT, one-sided amplitude normalized by window sum. dBFS is digital, never acoustic SPL.
export function analyzeAudio({ samples, sampleRate, startSample = 0, fftSize = 512, hop = 256, columns = 1000, floorDb = -100 }) {
  if (!(samples instanceof Float32Array) || !Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000 || samples.length > sampleRate * 30
      || ![256,512,1024,2048].includes(fftSize) || !Number.isInteger(hop) || hop < fftSize / 4 || hop > fftSize || !Number.isInteger(columns) || columns < 1 || columns > 2000 || !Number.isSafeInteger(startSample) || startSample < 0) throw new Error("Analysis requires at most 30 s of PCM and bounded FFT/hop/plot dimensions.");
  const bins = fftSize / 2 + 1, frames = Math.max(0, Math.floor((samples.length - fftSize) / hop) + 1);
  const width = Math.min(columns, Math.max(1, samples.length)), envelope = new Float32Array(width * 2), spectrum = new Float32Array(width * bins).fill(floorDb);
  const window = Float64Array.from({ length: fftSize }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / (fftSize - 1)));
  const windowSum = window.reduce((a,b) => a+b, 0), re = new Float64Array(fftSize), im = new Float64Array(fftSize);
  for (let x = 0; x < width; x++) {
    const a = Math.floor(x * samples.length / width), b = Math.floor((x + 1) * samples.length / width);
    let lo = 0, hi = 0;
    for (let i = a; i < b; i++) { if (!Number.isFinite(samples[i])) throw new Error("Non-finite audio sample."); lo = Math.min(lo, samples[i]); hi = Math.max(hi, samples[i]); }
    envelope[x * 2] = lo; envelope[x * 2 + 1] = hi;
  }
  for (let frame = 0; frame < frames; frame++) {
    for (let i = 0; i < fftSize; i++) { re[i] = samples[frame * hop + i] * window[i]; im[i] = 0; }
    // In-place radix-2 FFT with bounded scratch buffers reused for every frame.
    for (let i = 1, j = 0; i < fftSize; i++) { let bit = fftSize >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const v = re[i]; re[i] = re[j]; re[j] = v; } }
    for (let size = 2; size <= fftSize; size *= 2) {
      const angle = -2 * Math.PI / size;
      for (let base = 0; base < fftSize; base += size) for (let k = 0; k < size / 2; k++) {
        const c = Math.cos(angle * k), s = Math.sin(angle * k), a = base+k, b = a+size/2;
        const real = re[b]*c-im[b]*s, imaginary = re[b]*s+im[b]*c;
        re[b] = re[a]-real; im[b] = im[a]-imaginary; re[a] += real; im[a] += imaginary;
      }
    }
    const x = Math.min(width-1, Math.floor((frame*hop+fftSize/2) * width / samples.length));
    for (let bin = 0; bin < bins; bin++) {
      const amplitude = Math.hypot(re[bin], im[bin]) * (bin === 0 || bin === bins-1 ? 1 : 2) / windowSum;
      spectrum[x*bins+bin] = Math.max(spectrum[x*bins+bin], 20 * Math.log10(Math.max(1e-5, amplitude)));
    }
  }
  return { sampleRate, startSample, sampleCount: samples.length, fftSize, hop, bins, width, frames, floorDb, nyquist: sampleRate/2, binHz: sampleRate/fftSize, envelope, spectrum, normalization: "Hann / window sum; one-sided amplitude dBFS; peak per time column; blank columns have no FFT frame" };
}
