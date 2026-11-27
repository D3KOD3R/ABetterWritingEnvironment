// Reusable decoded-audio plots. Optional lifecycle overlays belong to the caller.
export function drawAudioAnalysis({ wave, spectrum, analysis, rangeStart, rangeLength }) {
  const w = wave.getContext("2d"), s = spectrum.getContext("2d");
  for (const [ctx,height] of [[w,110],[s,250]]) { ctx.fillStyle="#08131e"; ctx.fillRect(0,0,1000,height); ctx.font="12px monospace"; }
  w.strokeStyle="#70d9df"; w.beginPath();
  for (let x=0;x<analysis.width;x++) { const px=x*1000/analysis.width; w.moveTo(px,55-analysis.envelope[x*2]*43); w.lineTo(px,55-analysis.envelope[x*2+1]*43); }
  w.stroke(); w.fillStyle="#fff"; w.fillText(`PCM ±1 · ${rangeStart.toFixed(3)}–${(rangeStart+rangeLength).toFixed(3)} s (segment local)`,10,16);
  for (let x=0;x<analysis.width;x++) for(let bin=0;bin<analysis.bins;bin++) {
    const value=Math.max(0,Math.min(1,(analysis.spectrum[x*analysis.bins+bin]+100)/100));
    s.fillStyle=`rgb(${Math.round(255*value**2)},${Math.round(180*value)},${Math.round(180*Math.sin(value*Math.PI/1.4))})`;
    s.fillRect(x*1000/analysis.width,250-(bin+1)*250/analysis.bins,Math.ceil(1000/analysis.width),Math.ceil(250/analysis.bins));
  }
  s.fillStyle="#fff"; s.fillText(`${analysis.nyquist} Hz`,10,15); s.fillText("0 Hz",10,242);
}

export function playbackFraction(time, rangeStart, rangeLength) {
  return rangeLength > 0 ? (time-rangeStart)/rangeLength : NaN;
}

export async function decodeAudioForAnalysis(blob, { sampleRate, sampleCount, maxSeconds = 240 }) {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000 || !Number.isSafeInteger(sampleCount) || sampleCount < 1 || sampleCount > sampleRate*maxSeconds || blob.size > 50_000_000) throw new Error("Audio exceeds the bounded decode contract.");
  // Decode at the actual source rate, independent of the output device; upsampling restores no spectrum.
  const context = new OfflineAudioContext(1, 1, sampleRate);
  const buffer = await context.decodeAudioData(await blob.arrayBuffer());
  if (buffer.length !== sampleCount || buffer.sampleRate !== sampleRate) throw new Error("Decoded sample count/rate does not match the source registration.");
  return buffer;
}
