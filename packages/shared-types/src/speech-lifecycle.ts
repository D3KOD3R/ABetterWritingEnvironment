// Ephemeral contracts, not project-schema additions. Existing completed speech records remain portable.
export interface SpeechDestination {
  projectId: string;
  sceneId: string;
  anchorId?: number; // Session-only insertion anchor, frozen for each segment across caret moves.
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

// Machine preference; a capture freezes this value until every successor is acknowledged.
export type SpeechRetentionPolicy = "ram-only" | "until-durable-save" | "until-refinement-accepted" | "manual-deletion";
export interface SpeechTextCompletion {
  id: string;
  projectId: string;
  sceneId: string;
  captureEpoch: string;
  sampleCount: number;
  events: import("./speech-events.ts").SpeechRecognitionEvent[];
}
// Text-only completion has no asset reference and must never become a project audio record.
export interface SpeechResourceMetrics {
  retainedPcmHighWaterBytes: number;
  recordingPublicationCalls: number;
  encodingCalls: number;
  verificationCalls: number;
  encodingMs: number;
  verificationMs: number;
  encodedBytes: number;
  recognitionCpuMs: number | null;
  hostRssHighWaterBytes: number;
}
export type SpeechFinalization =
  | { kind: "text-only"; text: SpeechTextCompletion; message: string; resources: SpeechResourceMetrics }
  | { kind: "retained-audio"; record: import("./speech-events.ts").DictationSessionRecord; contentBase64: string; message: string; resources: SpeechResourceMetrics };
export interface SpeechPreviewCompletion { kind: "preview"; events: import("./speech-events.ts").SpeechRecognitionEvent[]; sampleCount: number; message: string; }
// Future catalogues declare modality without changing an author's retention preference.
export interface SpeechModelCapability {
  workflow: "live-stt" | "contextual-text-refinement" | "secondary-audio-transcription";
  input: "text" | "audio";
  requiresRetainedAudio: boolean;
}
