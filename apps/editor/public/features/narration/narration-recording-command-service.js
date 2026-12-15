// Intent: own narration recording start/stop command sequencing outside the editor shell.

import {
  createNarrationRecordingId,
  createNarrationRecordingInitialSessionOptions,
  createNarrationRecordingRuntime,
  createNarrationTakeSession,
  getSupportedNarrationRecordingMimeType,
} from "./narration-take-service.js";

function createPausedNarrationSession(selection, trackerStatus, {
  clone = null,
} = {}) {
  return createNarrationTakeSession(selection, {
    status: "paused",
    trackerStatus,
  }, {
    clone,
  });
}

function getNarrationDisplayLineNumber(selection) {
  const displayLineNumber = Number(selection?.displayLineNumber);
  if (Number.isInteger(displayLineNumber) && displayLineNumber > 0) {
    return displayLineNumber;
  }

  const lineNumber = Number(selection?.lineNumber);
  return Number.isInteger(lineNumber) && lineNumber > 0 ? lineNumber : null;
}

function formatNarrationTrackerListeningStatus(selection) {
  const lineNumber = getNarrationDisplayLineNumber(selection);
  return lineNumber
    ? `Speech tracker listening at line ${lineNumber}`
    : "Speech tracker listening";
}

function formatNarrationTrackerUnavailableStatus(selection) {
  const lineNumber = getNarrationDisplayLineNumber(selection);
  return lineNumber
    ? `Speech tracker unavailable; verse anchored at line ${lineNumber}.`
    : "Speech tracker unavailable; verse anchored.";
}

function normalizeSpeechProviderText(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

// Intent: tell the narrator why a take ended without audio when Stop arrived during microphone/recognizer setup.
export const NARRATION_START_CANCELLED_MESSAGE = "Narration take cancelled before recording started.";

function stopOrphanedSpeechRecognition(speechRecognition) {
  try {
    speechRecognition?.stop?.();
  } catch {
    // An orphaned recognizer that refuses to stop is already detached from any runtime.
  }
}

function createSpeechProviderRuntimePatch(speechRecognition) {
  return {
    speechProviderId: normalizeSpeechProviderText(speechRecognition?.providerId),
    speechProviderLabel: normalizeSpeechProviderText(speechRecognition?.providerLabel),
    speechProviderKind: normalizeSpeechProviderText(speechRecognition?.providerKind),
  };
}

export function createNarrationRecordingCommandService({
  getRuntime,
  setRuntime,
  resolveSelection,
  getProjectId,
  setSession,
  createTimer,
  getUserMedia,
  hasMicrophoneCapture,
  hasMediaRecorder,
  mediaRecorderConstructor,
  createRecorder,
  createRecognition,
  updateSessionFromRuntime,
  abortStart,
  finalizeRecording,
  clone = null,
  nowMs = () => Date.now(),
} = {}) {
  const requiredFunctions = {
    getRuntime,
    setRuntime,
    resolveSelection,
    getProjectId,
    setSession,
    createTimer,
    getUserMedia,
    hasMicrophoneCapture,
    hasMediaRecorder,
    createRecorder,
    createRecognition,
    updateSessionFromRuntime,
    abortStart,
    finalizeRecording,
    nowMs,
  };

  for (const [name, fn] of Object.entries(requiredFunctions)) {
    if (typeof fn !== "function") {
      throw new Error(`NarrationRecordingCommandService requires ${name}.`);
    }
  }

  // Intent: sequence browser recording setup while keeping UI/session rendering callback-driven.
  async function startRecording(sceneId = null) {
    if (getRuntime()) {
      return;
    }

    const { scene = null, selection = null } = resolveSelection(sceneId) ?? {};
    if (!scene || !selection) {
      setSession(createPausedNarrationSession(selection, "Select a verse before starting a narration take.", {
        clone,
      }));
      return;
    }

    if (!hasMicrophoneCapture()) {
      setSession(createPausedNarrationSession(selection, "Microphone capture is not available in this browser.", {
        clone,
      }));
      return;
    }

    if (!hasMediaRecorder()) {
      setSession(createPausedNarrationSession(selection, "MediaRecorder is not available in this browser.", {
        clone,
      }));
      return;
    }

    const projectId = getProjectId();
    const startedAtMs = nowMs();
    const recordingId = createNarrationRecordingId(selection, {
      nowMs: startedAtMs,
    });
    const mediaMimeType = getSupportedNarrationRecordingMimeType({
      mediaRecorder: mediaRecorderConstructor,
    });
    const runtime = createNarrationRecordingRuntime(selection, {
      recordingId,
      projectId,
      mediaMimeType,
      timerId: createTimer(),
      nowMs: startedAtMs,
      clone,
    });
    setRuntime(runtime);
    setSession(createNarrationTakeSession(
      selection,
      createNarrationRecordingInitialSessionOptions(runtime),
      { clone },
    ));

    // Each await below can interleave with Stop, a scene change, or another start. Re-check ownership after
    // every await so a stale start never writes into (or resurrects) a runtime it no longer owns.
    const isCurrentStart = () => getRuntime()?.recordingId === recordingId;
    const isStopRequested = () => getRuntime()?.stopRequested === true;

    let stream;
    try {
      stream = await getUserMedia({ audio: true });
    } catch (error) {
      if (isCurrentStart()) {
        await abortStart(selection, error);
      }
      return;
    }

    if (!isCurrentStart()) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    if (isStopRequested()) {
      await abortStart(selection, new Error(NARRATION_START_CANCELLED_MESSAGE), stream);
      return;
    }

    setRuntime({
      ...getRuntime(),
      stream,
    });

    let recorder;
    try {
      recorder = createRecorder(recordingId, stream, {
        mediaMimeType,
      });
    } catch (error) {
      await abortStart(selection, error, stream);
      return;
    }

    setRuntime({
      ...getRuntime(),
      mediaRecorder: recorder,
    });

    const speechRecognition = await createRecognition(recordingId, {
      projectId,
      selection,
      stream,
      mediaMimeType,
    });
    if (!isCurrentStart()) {
      // The take was aborted while the tracker was being created: the runtime (and its stream) is already
      // cleaned up, so only the newly created recognizer is left to release.
      stopOrphanedSpeechRecognition(speechRecognition);
      return;
    }
    if (isStopRequested()) {
      // Attach the recognizer first so the shared runtime cleanup releases it with the stream.
      setRuntime({
        ...getRuntime(),
        speechRecognition,
      });
      await abortStart(selection, new Error(NARRATION_START_CANCELLED_MESSAGE), stream);
      return;
    }
    if (speechRecognition) {
      setRuntime({
        ...getRuntime(),
        speechRecognition,
        ...createSpeechProviderRuntimePatch(speechRecognition),
        trackerStatus: formatNarrationTrackerListeningStatus(selection),
      });
      try {
        speechRecognition.start();
      } catch {
        setRuntime({
          ...getRuntime(),
          speechRecognition: null,
          speechProviderId: "",
          speechProviderLabel: "",
          speechProviderKind: "",
          trackerStatus: formatNarrationTrackerUnavailableStatus(selection),
        });
      }
    } else {
      setRuntime({
        ...getRuntime(),
        trackerStatus: formatNarrationTrackerUnavailableStatus(selection),
      });
    }

    updateSessionFromRuntime({
      status: "recording",
      trackerStatus: getRuntime()?.trackerStatus,
    });

    try {
      recorder.start(1000);
    } catch (error) {
      await abortStart(selection, error, stream);
    }
  }

  // Intent: centralize stop eligibility and fallback finalization for active recordings.
  async function stopRecording() {
    const runtime = getRuntime();
    if (runtime?.isStopping) {
      return;
    }

    if (!runtime) {
      return;
    }

    if (!runtime.mediaRecorder || runtime.mediaRecorder.state !== "recording") {
      // Stop pressed while start-up is still awaiting the microphone or recognizer. Previously this was
      // silently ignored and the take began recording anyway; record the request so start-up cancels itself
      // at its next ownership check.
      if (!runtime.stopRequested) {
        setRuntime({
          ...runtime,
          stopRequested: true,
          trackerStatus: "Cancelling narration take...",
        });
        // Start-up sessions are "paused" until the recorder starts; keep that so no follow UI activates.
        updateSessionFromRuntime({
          status: "paused",
          trackerStatus: "Cancelling narration take...",
        });
      }
      return;
    }

    const stoppingRuntime = {
      ...runtime,
      trackerStatus: "Saving narration take...",
      isStopping: true,
    };
    setRuntime(stoppingRuntime);
    updateSessionFromRuntime({
      status: "finalizing",
      trackerStatus: stoppingRuntime.trackerStatus,
    });

    try {
      stoppingRuntime.mediaRecorder.stop();
    } catch (error) {
      await finalizeRecording(stoppingRuntime.recordingId, error);
    }
  }

  return {
    startRecording,
    stopRecording,
  };
}
