import { AudioMixer } from '../core/audio-mixer';
import { MediaRecorderEngine } from '../core/media-recorder-engine';
import { finalizeAndSaveRecording, stopStreamTracks } from '../core/save-service';
import { QUALITY_PRESETS } from '../shared/constants/defaults';
import { sendRuntimeMessage, type OffscreenStartPayload, type RuntimeMessage } from '../shared/types/messages';
import type { ExtensionSettings } from '../shared/types/settings';

interface ActiveCapture {
  engine: MediaRecorderEngine;
  mixer: AudioMixer;
  displayStream: MediaStream;
  micStream: MediaStream | null;
  filename: string;
  settings: ExtensionSettings;
  stopping: boolean;
}

let active: ActiveCapture | null = null;

async function cleanupCapture(cap: ActiveCapture): Promise<void> {
  await cap.mixer.dispose();
  stopStreamTracks(cap.displayStream);
  stopStreamTracks(cap.micStream);
  if (active === cap) {
    active = null;
  }
}

async function startCapture(payload: OffscreenStartPayload): Promise<void> {
  if (active) {
    active.engine.discard();
    await cleanupCapture(active);
  }

  const preset = QUALITY_PRESETS[payload.settings.quality];
  let displayStream: MediaStream | null = null;
  let micStream: MediaStream | null = null;
  let warning: string | null = null;

  try {
    const videoConstraints = {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: payload.streamId,
        maxWidth: preset.maxWidth,
        maxHeight: preset.maxHeight,
        maxFrameRate: payload.settings.frameRate,
      },
    } as unknown as MediaTrackConstraints;

    const audioConstraints = payload.includeTabAudio
      ? ({
          mandatory: {
            chromeMediaSource: 'tab',
            chromeMediaSourceId: payload.streamId,
          },
        } as unknown as MediaTrackConstraints)
      : false;

    displayStream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: audioConstraints,
    });

    const videoTrack = displayStream.getVideoTracks()[0];
    if (!videoTrack) {
      throw new Error('No video track received from tab capture.');
    }

    if (payload.includeMic) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch {
        warning =
          payload.settings.locale === 'en'
            ? 'Microphone permission was not granted; recording continues without it.'
            : 'دسترسی میکروفون داده نشد؛ ضبط بدون میکروفون ادامه می‌یابد.';
      }
    }

    const mixer = new AudioMixer({
      displayStream,
      micStream,
      monitorDisplayAudio: payload.includeTabAudio && payload.monitorTabAudio,
      initialMuted: payload.startMuted,
    });
    await mixer.ensureRunning();

    const engine = new MediaRecorderEngine({
      videoTrack,
      audioTrack: mixer.getOutputTrack(),
      quality: payload.settings.quality,
      outputFormat: payload.settings.outputFormat,
      onTick: (elapsedMs) => {
        void sendRuntimeMessage({
          target: 'background',
          type: 'CAPTURE_TICK',
          payload: { elapsedMs },
        });
      },
      onTrackEnded: () => {
        void stopCapture();
      },
    });

    active = {
      engine,
      mixer,
      displayStream,
      micStream,
      filename: payload.filename,
      settings: payload.settings,
      stopping: false,
    };

    engine.start();

    await sendRuntimeMessage({
      target: 'background',
      type: 'CAPTURE_STARTED',
      payload: {
        host: 'offscreen',
        source: 'tab',
        filename: payload.filename,
        hasAudio: mixer.hasAudio,
        isMuted: mixer.isMuted,
        warning,
        startedAt: engine.startTimestamp,
      },
    });
  } catch (err) {
    stopStreamTracks(displayStream);
    stopStreamTracks(micStream);
    const message = err instanceof Error ? err.message : String(err);
    await sendRuntimeMessage({
      target: 'background',
      type: 'CAPTURE_ERROR',
      payload: { host: 'offscreen', message },
    });
  }
}

async function stopCapture(): Promise<void> {
  const cap = active;
  if (!cap || cap.stopping) return;
  cap.stopping = true;

  await sendRuntimeMessage({
    target: 'background',
    type: 'CAPTURE_STATE_CHANGED',
    payload: { phase: 'saving', elapsedMs: cap.engine.getElapsedMs() },
  });

  try {
    const result = await cap.engine.stop();
    await cleanupCapture(cap);

    const outcome = await finalizeAndSaveRecording({
      blob: result.blob,
      mimeType: result.mimeType,
      durationMs: result.durationMs,
      filename: cap.filename,
      settings: cap.settings,
    });

    if (outcome.outcome === 'download-blob') {
      await sendRuntimeMessage({
        target: 'background',
        type: 'CAPTURE_COMPLETED_DOWNLOAD',
        payload: {
          host: 'offscreen',
          blobUrl: outcome.blobUrl,
          relativePath: outcome.relativePath,
          filename: outcome.filename,
          saveAs: outcome.saveAs,
          saveMode: cap.settings.saveMode,
          durationMs: result.durationMs,
          sizeBytes: outcome.sizeBytes,
        },
      });
    } else if (outcome.outcome === 'saved-direct') {
      await sendRuntimeMessage({
        target: 'background',
        type: 'CAPTURE_COMPLETED_DIRECT',
        payload: {
          host: 'offscreen',
          filename: outcome.filename,
          savedPath: outcome.savedPath,
          saveMode: cap.settings.saveMode,
          durationMs: result.durationMs,
          sizeBytes: outcome.sizeBytes,
        },
      });
    } else {
      await sendRuntimeMessage({
        target: 'background',
        type: 'CAPTURE_NEEDS_REVIEW',
        payload: {
          host: 'offscreen',
          pendingId: outcome.pendingId,
          reason: outcome.reason,
          filename: outcome.filename,
          durationMs: result.durationMs,
          sizeBytes: outcome.sizeBytes,
        },
      });
    }
  } catch (err) {
    await cleanupCapture(cap);
    await sendRuntimeMessage({
      target: 'background',
      type: 'CAPTURE_ERROR',
      payload: {
        host: 'offscreen',
        message: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

async function discardCapture(): Promise<void> {
  const cap = active;
  if (!cap) return;
  cap.stopping = true;
  cap.engine.discard();
  await cleanupCapture(cap);
  await sendRuntimeMessage({
    target: 'background',
    type: 'CAPTURE_DISCARDED',
    payload: { host: 'offscreen' },
  });
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
  if (!message || message.target !== 'offscreen') return;

  switch (message.type) {
    case 'OFFSCREEN_START':
      void startCapture(message.payload);
      break;
    case 'OFFSCREEN_STOP':
      void stopCapture();
      break;
    case 'OFFSCREEN_PAUSE':
      if (active) {
        active.engine.pause();
        void sendRuntimeMessage({
          target: 'background',
          type: 'CAPTURE_STATE_CHANGED',
          payload: { phase: 'paused', elapsedMs: active.engine.getElapsedMs() },
        });
      }
      break;
    case 'OFFSCREEN_RESUME':
      if (active) {
        active.engine.resume();
        void sendRuntimeMessage({
          target: 'background',
          type: 'CAPTURE_STATE_CHANGED',
          payload: { phase: 'recording', elapsedMs: active.engine.getElapsedMs() },
        });
      }
      break;
    case 'OFFSCREEN_DISCARD':
      void discardCapture();
      break;
    case 'OFFSCREEN_SET_MUTE':
      if (active) {
        active.mixer.setMuted(message.payload.muted);
      }
      break;
    case 'OFFSCREEN_SET_FILENAME':
      if (active) {
        active.filename = message.payload.filename;
      }
      break;
    case 'OFFSCREEN_REVOKE_BLOB':
      try {
        URL.revokeObjectURL(message.payload.blobUrl);
      } catch {
        // ignore invalid URL
      }
      break;
  }
});
