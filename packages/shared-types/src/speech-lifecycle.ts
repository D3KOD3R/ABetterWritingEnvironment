// Ephemeral contracts, not project-schema additions. Existing completed speech records remain portable.
export interface SpeechDestination {
  projectId: string;
  sceneId: string;
  activeProjectRoot: string; // Runtime authority only; never serialized into a project record.
}
export interface SpeechSegmentBoundary {
  id: string;
  epoch: string;
  destination: SpeechDestination;
  startSample: number;
  endSample?: number;
  sourceStartSample: number;
  sourceSampleRate: number;
  estimatedOnsetSample?: number; // Absent at a rollover: ongoing speech has no newly observed onset.
  confirmationSample?: number;
  preRollSamples: number;
  silenceSeconds: number;
  reason?: "speech-silence" | "sample-cap-rollover" | "explicit-stop" | "speech-inactivity-300s" | "recovery-required";
}
export interface SpeechVadDecision {
  classifier: string;
  speech: boolean;
  probability: number | null; // WebRTC/libfvad exposes a decision; do not manufacture a probability.
  rms: number;
  peak: number;
  noiseRms: number;
}
