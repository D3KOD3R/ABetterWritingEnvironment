import { requestDictation } from "../../adapters/dictation-client.js";

// Narrow read-only observer surface. Playback can load registered project audio, never caller paths.
export function createDictationWorkbenchBridge({ state, mediaService, captureSnapshot, run }) {
  const records = () => (state.workspace?.speech?.sessions || []).filter(r => r.projectId === state.workspace?.project?.id);
  const context = () => ({ activeProjectRoot: state.projectFilePath, projectId: state.workspace?.project?.id });
  return Object.freeze({
    snapshot() {
      const capture = captureSnapshot();
      return structuredClone({ projectId: context().projectId, projectRoot: state.projectFilePath, run: run || null,
        capture, settings: { silenceSeconds: state.dictationView.settings?.silenceSeconds || 5, modelId: state.dictationView.settings?.liveModelId },
        records: records().slice(-500).reverse().map(({ events, ...record }) => record), recordsTruncated: records().length > 500,
        provenance: run ? "Controlled RUN: consult CASE evidence for fixture / physical input and source identity" : "Production observation; physical input provenance not independently attested",
      });
    },
    inventory: () => requestDictation("recordings-inventory", context()),
    openFolder: () => requestDictation("recordings-folder", context()),
    async load(id) {
      const record = records().find(r => r.id === id);
      if (!record?.recording || !/^assets\/audio\/dictation-[a-zA-Z0-9-]+\.flac$/.test(record.recording.projectRelativePath)) throw new Error("Choose a registered Dictation recording in the active project.");
      if (record.recording.bytes > 50_000_000 || record.sampleCount > record.sampleRate * 240) throw new Error("Playback analysis is bounded to 50 MB / 240 s per file.");
      const root = state.projectFilePath;
      const { blob } = await mediaService.loadMediaBlob({ filePath: record.recording.projectRelativePath, mediaMimeType: "audio/flac" });
      if (root !== state.projectFilePath) throw new Error("Active project changed during playback load.");
      const buffer = await blob.arrayBuffer();
      const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buffer))].map(v => v.toString(16).padStart(2,"0")).join("");
      if (buffer.byteLength !== record.recording.bytes || sha256 !== record.recording.sha256) throw new Error("Stored audio failed its registered byte count or SHA-256 check.");
      return { blob, record: structuredClone({ ...record, events: undefined }), sha256 };
    },
  });
}
