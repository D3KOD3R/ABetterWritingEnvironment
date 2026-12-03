// Normalized PCM16 thresholds, measured with the existing libfvad 20 ms classifier.
// A rolling two-second window needs 1.2 s of usable speech. One impulse (including
// VAD hangover) cannot pass; clipping restarts the window rather than being averaged away.
export const MICROPHONE_VALIDATION = Object.freeze({ version: 1, frameSamples: 320, windowFrames: 100, speechFrames: 60, minimumRms: .01, clippingPeak: .98 });

export function createMicrophoneValidation(vad) {
  const window = [];
  let pending = new Int16Array(0), passed = false;
  let result = { state: "insufficient", message: "Speak naturally for a few seconds.", progress: 0, rms: 0, peak: 0, passed: false };
  return {
    feed(pcm) {
      if (passed) return result;
      const samples = new Int16Array(pending.length + pcm.length); samples.set(pending); samples.set(pcm, pending.length);
      let offset = 0;
      for (; offset + 320 <= samples.length && !passed; offset += 320) {
        const decision = vad.classify(samples.subarray(offset, offset + 320));
        const clipping = decision.peak >= MICROPHONE_VALIDATION.clippingPeak;
        const acceptable = !clipping && decision.rms >= MICROPHONE_VALIDATION.minimumRms;
        if (clipping) window.length = 0;
        window.push(acceptable && decision.speech ? 1 : 0);
        if (window.length > MICROPHONE_VALIDATION.windowFrames) window.shift();
        const speech = window.reduce((a, b) => a + b, 0);
        passed = speech >= MICROPHONE_VALIDATION.speechFrames;
        result = { state: passed ? "passed" : clipping ? "clipping" : acceptable && decision.speech ? "acceptable" : "insufficient",
          message: passed ? "Microphone validated. Input test stopped." : clipping ? "Input is clipping. Lower microphone gain and try speaking again." : acceptable && decision.speech ? "Speech detected. Keep speaking naturally…" : decision.rms < MICROPHONE_VALIDATION.minimumRms ? "Signal too low. Speak closer or increase microphone gain." : "Waiting for sustained speech; background noise does not complete this test.",
          progress: Math.min(1, speech / MICROPHONE_VALIDATION.speechFrames), rms: decision.rms, peak: decision.peak, passed };
      }
      // Only a partial analysis frame survives; no recording or transcript is retained.
      pending = passed ? new Int16Array(0) : samples.slice(offset);
      return result;
    },
  };
}
