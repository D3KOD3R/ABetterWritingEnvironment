// Intent: connect narration recording to the repo-local desktop sherpa-onnx and whisper.cpp bridge.

import { normalizeNarrationTakeStatusText } from "./narration-take-service.js";
import {
  applyNarrationFollowTranscriptWindowToSnapshot,
} from "./narration-follow-transcript-window-service.js";

export const DESKTOP_SHERPA_ONNX_PROVIDER_ID = "local-sherpa-onnx";

function emitDesktopSpeechTrackerDebug(logger, event, message, context = {}) {
  if (
    !logger ||
    typeof logger.debug !== "function" ||
    (typeof logger.isEnabled === "function" && !logger.isEnabled())
  ) {
    return;
  }

  logger.debug("desktop-speech-tracker", event, message, context);
}

function findLocalSherpaProvider(providers) {
  return Array.isArray(providers)
    ? providers.find((provider) => provider?.id === DESKTOP_SHERPA_ONNX_PROVIDER_ID && provider.availability === "ready") ?? null
    : null;
}

// Intent: merge PCM chunks that queue up while the sidecar is busy instead of discarding them from live decode.
// Dropping a queued chunk (the previous policy) handed the streaming decoder audio with holes in it, which
// cost words and therefore follow evidence exactly when the machine was under load.
export const DEFAULT_MAX_COALESCED_AUDIO_MS = 3000;
// Intent: one failed request is noise; this many in a row means the local recognizer is not following.
const SIDECAR_FAILURE_STATUS_THRESHOLD = 3;

function decodeBase64Bytes(value) {
  const binary = atob(String(value ?? ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function encodeBase64Bytes(bytes) {
  let binary = "";
  const blockSize = 0x8000;
  for (let index = 0; index < bytes.length; index += blockSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + blockSize));
  }
  return btoa(binary);
}

export function coalesceNarrationPcmFrames(earlier, later) {
  if (!earlier) {
    return later;
  }
  if (!later) {
    return earlier;
  }
  const earlierBytes = decodeBase64Bytes(earlier.pcm16Base64);
  const laterBytes = decodeBase64Bytes(later.pcm16Base64);
  const merged = new Uint8Array(earlierBytes.length + laterBytes.length);
  merged.set(earlierBytes, 0);
  merged.set(laterBytes, earlierBytes.length);
  return {
    ...later,
    pcm16Base64: encodeBase64Bytes(merged),
    // Capture time is the start of the merged audio; sequence/flush metadata follow the newest chunk.
    capturedAtMs: earlier.capturedAtMs ?? later.capturedAtMs,
    durationMs: (Number(earlier.durationMs) || 0) + (Number(later.durationMs) || 0),
    byteLength: merged.byteLength,
    frameCount: (Number(earlier.frameCount) || 0) + (Number(later.frameCount) || 0),
    coalescedChunkCount: (Number(earlier.coalescedChunkCount) || 1) + (Number(later.coalescedChunkCount) || 1),
  };
}

function createTrackerStatus(provider) {
  return provider?.label
    ? `${provider.label} listening`
    : "Local speech tracker listening";
}

export function createDesktopRealtimeSpeechTrackerProvider({
  realtimeSpeechClient,
  liveAudioFrameService,
  getRuntime = () => null,
  applyRuntimePatch = () => {},
  refreshSession = () => {},
  resolveFollowMatch = () => null,
  logger = null,
  maxInFlightFrames = 1,
  maxQueuedFrames = 1,
  maxCoalescedAudioMs = DEFAULT_MAX_COALESCED_AUDIO_MS,
  applyLiveTranscriptPatches = true,
} = {}) {
  return {
    id: DESKTOP_SHERPA_ONNX_PROVIDER_ID,
    label: "Local sherpa-onnx Streaming",
    kind: "local-sherpa-onnx",
    availability: "ready",
    async createTracker(recordingId, context = {}) {
      const providersResponse = await realtimeSpeechClient.listProviders();
      const provider = findLocalSherpaProvider(providersResponse.providers);
      if (!provider) {
        emitDesktopSpeechTrackerDebug(
          logger,
          "narration-follow.local-sherpa-unavailable",
          "Repo-local sherpa-onnx provider is unavailable.",
          {
            recordingId,
            providerCount: providersResponse.providers?.length ?? 0,
            errorMessage: providersResponse.error?.message ?? providersResponse.value?.message ?? "",
          },
        );
        return null;
      }

      const sessionResponse = await realtimeSpeechClient.startSession({
        projectId: context.projectId,
        recordingId,
        sceneId: context.selection?.sceneId,
        blockId: context.selection?.blockId,
        language: "en-US",
        sampleRate: 16000,
        channelCount: 1,
        preferredProviderId: provider.id,
      });
      if (!sessionResponse.ok || !sessionResponse.value?.ok || !sessionResponse.value?.session?.id) {
        emitDesktopSpeechTrackerDebug(
          logger,
          "narration-follow.local-sherpa-start-failed",
          "Repo-local sherpa-onnx session could not start.",
          {
            recordingId,
            errorMessage: sessionResponse.error?.message ?? sessionResponse.value?.message ?? "",
          },
        );
        return null;
      }

      const desktopSession = sessionResponse.value.session;
      let audioFrameHandle = null;
      let stopped = false;
      let finalizePromise = null;
      let inFlightFrames = 0;
      let droppedFrames = 0;
      let queuedFrame = null;
      const pendingFrameSends = new Set();
      const pendingArchiveSends = new Set();
      let lastFinalTranscript = "";
      // Cleanup-only trackers (paired with browser speech) can be promoted to drive follow at runtime when the
      // primary live provider fails, so this is per-tracker state rather than the provider-level option.
      let liveTranscriptPatchesEnabled = applyLiveTranscriptPatches;
      let consecutiveFrameFailures = 0;
      let lastFrameFailureMessage = "";

      const patchActiveRuntime = (patch) => {
        const runtime = getRuntime();
        if (!runtime || runtime.recordingId !== recordingId) {
          return;
        }
        applyRuntimePatch(recordingId, patch);
        refreshSession();
      };

      const applyTranscriptSnapshot = (rawSpeechSnapshot) => {
        const speechSnapshot = applyNarrationFollowTranscriptWindowToSnapshot(rawSpeechSnapshot);
        const transcript = normalizeNarrationTakeStatusText(speechSnapshot?.transcript);
        if (!transcript) {
          return;
        }
        if (!liveTranscriptPatchesEnabled) {
          return;
        }
        const runtime = getRuntime();
        const follow = typeof resolveFollowMatch === "function"
          ? resolveFollowMatch({ recordingId, transcript, runtime, speechSnapshot })
          : null;
        emitDesktopSpeechTrackerDebug(
          logger,
          "narration-follow.local-sherpa-snapshot",
          "Received repo-local sherpa-onnx transcript snapshot.",
          {
            recordingId,
            sessionId: desktopSession.id,
            transcriptLength: transcript.length,
            changedTranscriptLength: speechSnapshot?.changedTranscript?.length ?? 0,
            sourceTranscriptWordCount: speechSnapshot?.transcriptWindow?.sourceTranscriptWordCount ?? 0,
            transcriptWindowWordCount: speechSnapshot?.transcriptWindow?.transcriptWindowWordCount ?? 0,
            transcriptWindowed: speechSnapshot?.transcriptWindow?.isTranscriptWindowed === true,
            isEndpoint: speechSnapshot?.isEndpoint === true,
            followStatus: follow?.status ?? "",
            matchedBlockId: follow?.followSelection?.blockId ?? "",
            confidence: follow?.followSelection?.confidence ?? null,
          },
        );
        patchActiveRuntime({
          transcript,
          liveTranscript: transcript,
          liveChangedTranscript: normalizeNarrationTakeStatusText(speechSnapshot?.changedTranscript),
          liveTranscriptUpdatedAt: normalizeNarrationTakeStatusText(speechSnapshot?.receivedAt) || new Date().toISOString(),
          speechSnapshot,
          trackerStatus: follow?.trackerStatus || "Local speech tracker active",
          followSelection: follow?.followSelection ?? runtime?.followSelection ?? null,
          followMatch: follow?.match ?? runtime?.followMatch ?? null,
        });
      };

      async function sendFrame(frame) {
        if (stopped) {
          return;
        }
        inFlightFrames += 1;
        try {
          const response = await realtimeSpeechClient.sendAudioFrame({
            sessionId: desktopSession.id,
            ...frame,
          });
          if (!response.ok || response.value?.ok === false) {
            // Previously ignored: a dead sidecar looked identical to a quiet narrator.
            recordFrameFailure(response.error?.message ?? response.value?.message ?? "Local speech request failed.");
            return;
          }
          recordFrameSuccess();
          const speechSnapshot = response.value?.transcriptSnapshot;
          if (speechSnapshot?.transcript) {
            applyTranscriptSnapshot(speechSnapshot);
          }
        } catch (error) {
          recordFrameFailure(error instanceof Error ? error.message : String(error ?? ""));
        } finally {
          inFlightFrames -= 1;
        }
      }

      function recordFrameFailure(errorMessage) {
        consecutiveFrameFailures += 1;
        lastFrameFailureMessage = normalizeNarrationTakeStatusText(errorMessage) || "Local speech request failed.";
        emitDesktopSpeechTrackerDebug(
          logger,
          "narration-follow.local-audio-chunk-error",
          "A local PCM chunk could not be processed by the desktop sidecar.",
          {
            recordingId,
            sessionId: desktopSession.id,
            consecutiveFrameFailures,
            errorMessage: lastFrameFailureMessage,
          },
        );
        // Only the tracker currently driving follow owns the visible status; a cleanup-only tracker must not
        // overwrite the live provider's status, but its failures stay in the debug log above.
        if (liveTranscriptPatchesEnabled && consecutiveFrameFailures === SIDECAR_FAILURE_STATUS_THRESHOLD) {
          patchActiveRuntime({
            trackerStatus: `Local speech tracker error: ${lastFrameFailureMessage}`,
          });
        }
      }

      function recordFrameSuccess() {
        if (consecutiveFrameFailures >= SIDECAR_FAILURE_STATUS_THRESHOLD && liveTranscriptPatchesEnabled) {
          patchActiveRuntime({
            trackerStatus: "Local speech tracker recovered",
          });
        }
        consecutiveFrameFailures = 0;
      }

      async function archiveFrame(frame, reason = "stale-live-chunk") {
        if (stopped || !frame) {
          return;
        }
        try {
          await realtimeSpeechClient.sendAudioFrame({
            sessionId: desktopSession.id,
            ...frame,
            skipLiveDecode: true,
          });
          emitDesktopSpeechTrackerDebug(
            logger,
            "narration-follow.local-audio-chunk-archived",
            "Archived a local PCM chunk for stop-time cleanup without live decoding.",
            {
              recordingId,
              sessionId: desktopSession.id,
              reason,
              durationMs: Math.round(Number(frame?.durationMs) || 0),
              byteLength: frame?.byteLength ?? 0,
            },
          );
        } catch (error) {
          emitDesktopSpeechTrackerDebug(
            logger,
            "narration-follow.local-audio-archive-error",
            "A local PCM chunk could not be archived for stop-time cleanup.",
            {
              recordingId,
              sessionId: desktopSession.id,
              reason,
              errorMessage: error instanceof Error ? error.message : String(error ?? ""),
            },
          );
        }
      }

      function archiveFrameInBackground(frame, reason = "stale-live-chunk") {
        const archivePromise = archiveFrame(frame, reason);
        pendingArchiveSends.add(archivePromise);
        archivePromise.finally(() => {
          pendingArchiveSends.delete(archivePromise);
        });
        return archivePromise;
      }

      function sendFrameInBackground(frame) {
        const sendPromise = sendFrame(frame);
        pendingFrameSends.add(sendPromise);
        sendPromise.finally(() => {
          pendingFrameSends.delete(sendPromise);
          if (stopped || !queuedFrame || inFlightFrames >= maxInFlightFrames) {
            return;
          }

          const nextFrame = queuedFrame;
          queuedFrame = null;
          sendFrameInBackground(nextFrame);
        });
        return sendPromise;
      }

      function queueFrame(frame) {
        if (stopped) {
          return;
        }
        if (inFlightFrames < maxInFlightFrames) {
          sendFrameInBackground(frame);
          return;
        }

        if (maxQueuedFrames > 0) {
          const queuedDurationMs = Number(queuedFrame?.durationMs) || 0;
          if (queuedFrame && queuedDurationMs + (Number(frame?.durationMs) || 0) > maxCoalescedAudioMs) {
            // Sustained overload: the decoder is more than a few seconds behind. Keep cleanup audio complete
            // (archive) but let live decoding skip ahead so follow does not trail further and further behind.
            droppedFrames += 1;
            archiveFrameInBackground(queuedFrame, "live-backlog-exceeded");
            queuedFrame = frame;
          } else {
            queuedFrame = coalesceNarrationPcmFrames(queuedFrame, frame);
          }
        } else {
          droppedFrames += 1;
          queuedFrame = null;
          archiveFrameInBackground(frame, "live-queue-disabled");
        }
        emitDesktopSpeechTrackerDebug(
          logger,
          "narration-follow.local-audio-chunk-queued",
          queuedFrame
            ? "Queued the latest local PCM chunk while the desktop sidecar is busy."
            : "Dropped a local PCM chunk because the desktop sidecar queue is disabled.",
          {
            recordingId,
            sessionId: desktopSession.id,
            queued: Boolean(queuedFrame),
            queuedDurationMs: Math.round(Number(queuedFrame?.durationMs) || 0),
            coalescedChunkCount: queuedFrame?.coalescedChunkCount ?? 1,
            droppedFrames,
            maxInFlightFrames,
            durationMs: Math.round(Number(frame?.durationMs) || 0),
            byteLength: frame?.byteLength ?? 0,
          },
        );
      }

      async function drainQueuedFrames() {
        while (queuedFrame || pendingFrameSends.size > 0 || pendingArchiveSends.size > 0) {
          if (queuedFrame && inFlightFrames < maxInFlightFrames) {
            const nextFrame = queuedFrame;
            queuedFrame = null;
            sendFrameInBackground(nextFrame);
          }
          const pending = [...pendingFrameSends, ...pendingArchiveSends];
          if (!pending.length) {
            break;
          }
          await Promise.allSettled(pending);
        }
      }

      async function finalizeTranscript() {
        if (finalizePromise) {
          return finalizePromise;
        }
        finalizePromise = (async () => {
          if (stopped) {
            return lastFinalTranscript;
          }
          audioFrameHandle?.stop?.();
          await drainQueuedFrames();
          stopped = true;
          const response = await realtimeSpeechClient.stopSession({
            sessionId: desktopSession.id,
          });
          const speechSnapshot = response.value?.transcriptSnapshot
            ? applyNarrationFollowTranscriptWindowToSnapshot(response.value.transcriptSnapshot)
            : null;
          if (speechSnapshot?.transcript) {
            applyTranscriptSnapshot(speechSnapshot);
          }
          lastFinalTranscript = normalizeNarrationTakeStatusText(response.value?.finalTranscript)
            || normalizeNarrationTakeStatusText(speechSnapshot?.transcript)
            || lastFinalTranscript;
          patchActiveRuntime({
            cleanupTranscript: lastFinalTranscript,
            liveTranscript: normalizeNarrationTakeStatusText(speechSnapshot?.transcript) || getRuntime()?.liveTranscript || "",
            speechSnapshot: speechSnapshot ?? getRuntime()?.speechSnapshot ?? null,
          });
          emitDesktopSpeechTrackerDebug(
            logger,
            "narration-follow.local-sherpa-stopped",
            "Stopped repo-local sherpa-onnx tracking and collected whisper.cpp cleanup transcript.",
            {
              recordingId,
              sessionId: desktopSession.id,
              finalTranscriptLength: lastFinalTranscript.length,
              whisperAvailable: response.value?.whisper?.available === true,
              whisperError: response.value?.whisper?.errorMessage ?? "",
              droppedFrames,
            },
          );
          return lastFinalTranscript;
        })();
        return finalizePromise;
      }

      return {
        providerId: provider.id,
        providerLabel: provider.label,
        providerKind: provider.kind,
        start() {
          patchActiveRuntime({
            trackerStatus: createTrackerStatus(provider),
          });
          audioFrameHandle = liveAudioFrameService.start({
            stream: context.stream,
            onFrame: (frame) => {
              queueFrame(frame);
            },
          });
          if (!audioFrameHandle) {
            patchActiveRuntime({
              trackerStatus: "Local PCM capture unavailable; recording remains anchored.",
            });
          }
        },
        stop() {
          void finalizeTranscript();
        },
        // Intent: let a primary-with-cleanup composite hand live follow to this local tracker when the primary
        // live provider fails mid-take (for example browser speech losing its network service).
        promoteToLive(reason = "") {
          if (stopped) {
            return false;
          }
          liveTranscriptPatchesEnabled = true;
          emitDesktopSpeechTrackerDebug(
            logger,
            "narration-follow.local-sherpa-promoted",
            "Promoted the local sherpa-onnx tracker to drive live narration follow.",
            { recordingId, sessionId: desktopSession.id, reason },
          );
          return true;
        },
        isLiveCapable: () => !stopped && Boolean(audioFrameHandle),
        finalizeTranscript,
      };
    },
  };
}
