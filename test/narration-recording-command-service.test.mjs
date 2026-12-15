// Intent: verify narration recording start/stop command sequencing stays outside app.js.
import assert from "node:assert/strict";

import {
  createNarrationRecordingCommandService,
  NARRATION_START_CANCELLED_MESSAGE,
} from "../apps/editor/public/features/narration/narration-recording-command-service.js";

export async function runNarrationRecordingCommandServiceTest() {
  const events = [];
  const selection = {
    sceneId: "scene-1",
    sceneTitle: "Scene One",
    blockId: "block-1",
    lineNumber: 1,
    displayLineNumber: 315,
    verseText: "Line one.",
  };
  let runtime = null;
  let session = null;
  const stream = {
    getTracks() {
      return [{ stop: () => events.push("track.stop") }];
    },
  };
  const recorder = {
    state: "recording",
    start(timeslice) {
      events.push(`recorder.start:${timeslice}`);
    },
    stop() {
      events.push("recorder.stop");
    },
  };
  const recognition = {
    providerId: "browser-web-speech",
    providerLabel: "Browser Web Speech",
    providerKind: "browser-web-speech",
    start() {
      events.push("speech.start");
    },
  };
  const service = createNarrationRecordingCommandService({
    getRuntime: () => runtime,
    setRuntime: (value) => {
      runtime = value;
      events.push(`runtime.set:${value?.trackerStatus ?? "null"}`);
    },
    resolveSelection: () => ({ scene: { sceneId: "scene-1" }, selection }),
    getProjectId: () => "project-1",
    setSession: (value) => {
      session = value;
      events.push(`session.set:${value.trackerStatus}`);
    },
    createTimer: () => 99,
    getUserMedia: async () => {
      events.push("microphone.request");
      return stream;
    },
    hasMicrophoneCapture: () => true,
    hasMediaRecorder: () => true,
    mediaRecorderConstructor: { isTypeSupported: (candidate) => candidate === "audio/webm" },
    createRecorder: () => {
      events.push("recorder.create");
      return recorder;
    },
    createRecognition: () => {
      events.push("speech.create");
      return recognition;
    },
    updateSessionFromRuntime: (overrides = {}) => events.push(`session.refresh:${overrides.status ?? ""}:${overrides.trackerStatus ?? ""}`),
    abortStart: async () => events.push("abort"),
    finalizeRecording: async () => events.push("finalize"),
    nowMs: () => 36,
  });

  await service.startRecording("scene-1");
  assert.equal(runtime.recordingId, "take-10-scene-1-block-1");
  assert.equal(runtime.stream, stream);
  assert.equal(runtime.mediaRecorder, recorder);
  assert.equal(runtime.speechRecognition, recognition);
  assert.equal(runtime.speechProviderId, "browser-web-speech");
  assert.equal(runtime.speechProviderLabel, "Browser Web Speech");
  assert.equal(session.recordingId, "take-10-scene-1-block-1");

  await service.stopRecording();

  assert.deepEqual(events, [
    "runtime.set:Requesting microphone access...",
    "session.set:Requesting microphone access...",
    "microphone.request",
    "runtime.set:Requesting microphone access...",
    "recorder.create",
    "runtime.set:Requesting microphone access...",
    "speech.create",
    "runtime.set:Speech tracker listening at line 315",
    "speech.start",
    "session.refresh:recording:Speech tracker listening at line 315",
    "recorder.start:1000",
    "runtime.set:Saving narration take...",
    "session.refresh:finalizing:Saving narration take...",
    "recorder.stop",
  ]);

  await service.stopRecording();
  assert.equal(events.filter((event) => event === "recorder.stop").length, 1);

  runtime = null;
  session = null;
  const missingSelectionService = createNarrationRecordingCommandService({
    getRuntime: () => runtime,
    setRuntime: (value) => {
      runtime = value;
    },
    resolveSelection: () => ({ scene: null, selection: null }),
    getProjectId: () => "project-1",
    setSession: (value) => {
      session = value;
    },
    createTimer: () => 1,
    getUserMedia: async () => stream,
    hasMicrophoneCapture: () => true,
    hasMediaRecorder: () => true,
    mediaRecorderConstructor: null,
    createRecorder: () => recorder,
    createRecognition: () => null,
    updateSessionFromRuntime: () => {},
    abortStart: async () => {},
    finalizeRecording: async () => {},
    nowMs: () => 36,
  });
  await missingSelectionService.startRecording("missing");
  assert.equal(session.trackerStatus, "Select a verse before starting a narration take.");

  // Regression: Stop pressed while the microphone prompt is pending used to be ignored, and the take then
  // started recording anyway. Start-up must cancel at its next ownership check and never start the recorder.
  {
    const startupEvents = [];
    let startupRuntime = null;
    let releaseMicrophone;
    const microphoneGate = new Promise((resolve) => {
      releaseMicrophone = resolve;
    });
    const startupService = createNarrationRecordingCommandService({
      getRuntime: () => startupRuntime,
      setRuntime: (value) => {
        startupRuntime = value;
      },
      resolveSelection: () => ({ scene: { sceneId: "scene-1" }, selection }),
      getProjectId: () => "project-1",
      setSession: () => {},
      createTimer: () => 1,
      getUserMedia: async () => {
        await microphoneGate;
        return stream;
      },
      hasMicrophoneCapture: () => true,
      hasMediaRecorder: () => true,
      mediaRecorderConstructor: null,
      createRecorder: () => {
        startupEvents.push("recorder.create");
        return { state: "inactive", start: () => startupEvents.push("recorder.start"), stop() {} };
      },
      createRecognition: () => {
        startupEvents.push("speech.create");
        return recognition;
      },
      updateSessionFromRuntime: (overrides = {}) => startupEvents.push(`session.refresh:${overrides.status ?? ""}:${overrides.trackerStatus ?? ""}`),
      abortStart: async (_selection, error) => {
        startupEvents.push(`abort:${error?.message ?? ""}`);
        startupRuntime = null;
      },
      finalizeRecording: async () => startupEvents.push("finalize"),
      nowMs: () => 36,
    });
    const starting = startupService.startRecording("scene-1");
    await startupService.stopRecording();
    assert.equal(startupRuntime.stopRequested, true);
    releaseMicrophone();
    await starting;
    assert.deepEqual(startupEvents, [
      "session.refresh:paused:Cancelling narration take...",
      `abort:${NARRATION_START_CANCELLED_MESSAGE}`,
    ]);
  }

  // Regression: a take aborted while the speech tracker is being created must not be resurrected by the
  // late tracker result, and the orphaned recognizer must be stopped.
  {
    let lateRuntime = null;
    let recognizerStopped = false;
    const lateService = createNarrationRecordingCommandService({
      getRuntime: () => lateRuntime,
      setRuntime: (value) => {
        lateRuntime = value;
      },
      resolveSelection: () => ({ scene: { sceneId: "scene-1" }, selection }),
      getProjectId: () => "project-1",
      setSession: () => {},
      createTimer: () => 1,
      getUserMedia: async () => stream,
      hasMicrophoneCapture: () => true,
      hasMediaRecorder: () => true,
      mediaRecorderConstructor: null,
      createRecorder: () => ({ state: "inactive", start() {}, stop() {} }),
      createRecognition: async () => {
        // Simulates the runtime being torn down (abort, scene change) while the tracker initializes.
        lateRuntime = null;
        return { start() {}, stop: () => { recognizerStopped = true; } };
      },
      updateSessionFromRuntime: () => {},
      abortStart: async () => {},
      finalizeRecording: async () => {},
      nowMs: () => 36,
    });
    await lateService.startRecording("scene-1");
    assert.equal(lateRuntime, null);
    assert.equal(recognizerStopped, true);
  }
}
