// Intent: persist desktop-local settings such as project roots and last-used project file paths.
import { speechRetentionPolicy } from "../../../packages/shared-types/src/speech-retention.js";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";

import type { DesktopSettingsSnapshot } from "../../../packages/shared-types/src/index.ts";

// Intent: keep the desktop host's persistent runtime state outside the browser cache.
const DESKTOP_SETTINGS_STATE_PATH = fileURLToPath(new URL("../.desktop-state.json", import.meta.url));

let speechSettingsLocked = (_patch: Partial<DesktopSettingsSnapshot>) => false;
// All machine-settings writers share this guard, including the older Local AI routes.
export function setSpeechSettingsLock(check: (patch: Partial<DesktopSettingsSnapshot>) => boolean) { const previous = speechSettingsLocked; speechSettingsLocked = check; return previous; }

function createDefaultDesktopSettingsSnapshot(): DesktopSettingsSnapshot {
  return {
    speech: { retentionPolicy: "ram-only" },
    executionMode: "local-only",
    modelRoot: "C:\\Models\\AuthorSuite",
    assetRoot: "C:\\AuthorAssets",
    projectRoot: "",
    spotifyClientId: normalizeDesktopPublicId(process.env.ABE_SPOTIFY_CLIENT_ID),
    lastProjectFilePath: "",
    lastProjectFilePathExplicit: false,
  };
}

function normalizeDesktopSettingsSnapshot(candidate: unknown): DesktopSettingsSnapshot {
  const defaults = createDefaultDesktopSettingsSnapshot();
  const normalized = candidate && typeof candidate === "object" && !Array.isArray(candidate)
    ? candidate as Partial<DesktopSettingsSnapshot>
    : {};
  const normalizedProjectFilePath = typeof normalized.lastProjectFilePath === "string"
    ? normalized.lastProjectFilePath.trim()
    : "";
  const hasAbsoluteProjectFilePath = Boolean(normalizedProjectFilePath) && /[\\/]/.test(normalizedProjectFilePath);

  // Onboarding evidence is machine-owned, never inferred from a historical step number.
  const speech = normalized.speech;
  const candidateValidation = speech?.microphoneValidation;
  const microphoneValidation = candidateValidation?.version === 1
    && typeof candidateValidation.deviceId === "string" && candidateValidation.deviceId === (speech?.deviceId || "")
    && Number.isInteger(candidateValidation.channel) && candidateValidation.channel >= 0 && candidateValidation.channel < 32 && candidateValidation.channel === (speech?.channel || 0)
    ? { version: 1 as const, deviceId: candidateValidation.deviceId, channel: candidateValidation.channel, groupId: typeof candidateValidation.groupId === "string" ? candidateValidation.groupId : "" } : null;
  return {
    speech: {
      retentionPolicy: speechRetentionPolicy(speech?.retentionPolicy),
      microphoneValidation,
      refinementPreference: speech?.refinementPreference === "deferred" ? "deferred" : "",
      pinnedSections: [...new Set((Array.isArray(speech?.pinnedSections) ? speech.pinnedSections : []).filter(id => ["microphone", "live-model", "refinement", "recording", "runtime", "recovery"].includes(id)))],
      setupComplete: speech?.setupComplete === true && Boolean(microphoneValidation && speech.refinementPreference === "deferred" && typeof speech.liveModelId === "string" && speech.liveModelId),
      setupStage: [1, 2, 3].includes(Number(normalized.speech?.setupStage)) ? Number(normalized.speech?.setupStage) : 1,
      liveModelId: typeof normalized.speech?.liveModelId === "string" ? normalized.speech.liveModelId : "",
      refinementModelId: typeof normalized.speech?.refinementModelId === "string" ? normalized.speech.refinementModelId : "",
      deviceId: typeof normalized.speech?.deviceId === "string" ? normalized.speech.deviceId : "",
      channel: Number.isInteger(normalized.speech?.channel) && Number(normalized.speech?.channel) >= 0 ? normalized.speech!.channel : 0,
      silenceSeconds: Number.isInteger(normalized.speech?.silenceSeconds) && Number(normalized.speech?.silenceSeconds) >= 1 && Number(normalized.speech?.silenceSeconds) <= 60 ? normalized.speech!.silenceSeconds : 5,
    },
    executionMode: normalized.executionMode === "hybrid" ? "hybrid" : defaults.executionMode,
    modelRoot: typeof normalized.modelRoot === "string" && normalized.modelRoot.trim()
      ? normalized.modelRoot.trim()
      : defaults.modelRoot,
    assetRoot: typeof normalized.assetRoot === "string" && normalized.assetRoot.trim()
      ? normalized.assetRoot.trim()
      : defaults.assetRoot,
    projectRoot: typeof normalized.projectRoot === "string" && normalized.projectRoot.trim()
      ? normalized.projectRoot.trim()
      : defaults.projectRoot,
    spotifyClientId: normalizeDesktopPublicId(normalized.spotifyClientId) || defaults.spotifyClientId,
    lastProjectFilePath: hasAbsoluteProjectFilePath ? normalizedProjectFilePath : defaults.lastProjectFilePath,
    lastProjectFilePathExplicit: normalized.lastProjectFilePathExplicit === true && hasAbsoluteProjectFilePath,
  };
}

function normalizeDesktopPublicId(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readDesktopSettingsState(): DesktopSettingsSnapshot {
  let candidate;
  try { candidate = JSON.parse(readFileSync(DESKTOP_SETTINGS_STATE_PATH, "utf8")); }
  catch { return createDefaultDesktopSettingsSnapshot(); }
  // Invalid explicit policy is a configuration error, never permission to change storage mode.
  return normalizeDesktopSettingsSnapshot(candidate);
}

function writeDesktopSettingsState(snapshot: DesktopSettingsSnapshot): void {
  const resolvedPath = resolvePath(DESKTOP_SETTINGS_STATE_PATH);
  mkdirSync(dirname(resolvedPath), { recursive: true });
  writeFileSync(resolvedPath, JSON.stringify(snapshot, null, 2), "utf8");
}

// Intent: expose the current desktop settings snapshot to both the workspace seed and API routes.
export function createDesktopSettingsSnapshot(): DesktopSettingsSnapshot {
  return readDesktopSettingsState();
}

// Intent: update only the desktop settings fields the browser is allowed to persist.
export function updateDesktopSettingsSnapshot(patch: Partial<DesktopSettingsSnapshot>): DesktopSettingsSnapshot {
  if (patch.speech && "retentionPolicy" in patch.speech) speechRetentionPolicy(patch.speech.retentionPolicy);
  if (patch.speech && "silenceSeconds" in patch.speech && (!Number.isInteger(patch.speech.silenceSeconds) || Number(patch.speech.silenceSeconds) < 1 || Number(patch.speech.silenceSeconds) > 60)) throw new Error("Speech silence timeout must be an integer from 1 to 60 seconds.");
  if (speechSettingsLocked(patch) && (patch.speech || patch.modelRoot)) throw new Error("Stop and finalize capture before changing speech or model-library settings.");
  const previous = readDesktopSettingsState();
  const nextSnapshot = normalizeDesktopSettingsSnapshot({
    ...previous,
    ...patch,
    // Independent settings surfaces must not reset an explicit retention preference.
    speech: patch.speech ? { ...previous.speech, ...patch.speech } : previous.speech,
  });
  writeDesktopSettingsState(nextSnapshot);
  return nextSnapshot;
}
