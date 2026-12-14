export const SPEECH_RETENTION_POLICIES = Object.freeze(["ram-only", "until-durable-save", "until-refinement-accepted", "manual-deletion"]);
export function speechRetentionPolicy(value = "ram-only") {
  if (!SPEECH_RETENTION_POLICIES.includes(value)) throw new Error("Invalid speech audio retention policy.");
  return value;
}
export function retainsSpeechAudio(value) { return speechRetentionPolicy(value) !== "ram-only"; }
