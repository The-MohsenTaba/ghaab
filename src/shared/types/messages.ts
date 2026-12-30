import type { CaptureSource, ExtensionSettings, SaveMode } from './settings';
import type { PendingReason, RecordingSessionState } from './recording';

export interface StartTabRecordingPayload {
  filename: string;
  includeTabAudio: boolean;
  includeMic: boolean;
  startMuted: boolean;
}

export interface OpenScreenRecorderPayload {
  filename?: string;
  includeTabAudio?: boolean;
  includeMic?: boolean;
  startMuted?: boolean;
  autoCloseTabOnFinish?: boolean;
}

export interface OffscreenStartPayload {
  streamId: string;
  tabId: number;
  tabTitle: string;
  filename: string;
  includeTabAudio: boolean;
  includeMic: boolean;
  startMuted: boolean;
  monitorTabAudio: boolean;
  settings: ExtensionSettings;
}

export type RuntimeMessage =
  // UI -> Background
  | { target: 'background'; type: 'GET_STATE' }
  | { target: 'background'; type: 'START_TAB_RECORDING'; payload: StartTabRecordingPayload }
  | { target: 'background'; type: 'OPEN_SCREEN_RECORDER'; payload?: OpenScreenRecorderPayload }
  | { target: 'background'; type: 'STOP_RECORDING' }
  | { target: 'background'; type: 'PAUSE_RECORDING' }
  | { target: 'background'; type: 'RESUME_RECORDING' }
  | { target: 'background'; type: 'DISCARD_RECORDING' }
  | { target: 'background'; type: 'CANCEL_COUNTDOWN' }
  | { target: 'background'; type: 'SET_MUTE'; payload: { muted: boolean } }
  | { target: 'background'; type: 'SET_FILENAME'; payload: { filename: string } }
  | { target: 'background'; type: 'CLEAR_FEEDBACK' }
  | { target: 'background'; type: 'SHOW_DOWNLOAD_IN_FOLDER'; payload: { downloadId: number } }
  | {
      target: 'background';
      type: 'REGISTER_RECORDER_TAB';
      payload: { source: CaptureSource; tabTitle: string; filename: string; includeTabAudio: boolean; includeMic: boolean; isMuted: boolean };
    }
  | {
      target: 'background';
      type: 'RECORD_EXTERNAL_SAVE';
      payload: {
        filename: string;
        savedPath: string;
        saveMode: SaveMode;
        durationMs: number;
        sizeBytes: number;
        downloadId?: number;
      };
    }

  // Background -> Offscreen
  | { target: 'offscreen'; type: 'OFFSCREEN_START'; payload: OffscreenStartPayload }
  | { target: 'offscreen'; type: 'OFFSCREEN_STOP' }
  | { target: 'offscreen'; type: 'OFFSCREEN_PAUSE' }
  | { target: 'offscreen'; type: 'OFFSCREEN_RESUME' }
  | { target: 'offscreen'; type: 'OFFSCREEN_DISCARD' }
  | { target: 'offscreen'; type: 'OFFSCREEN_SET_MUTE'; payload: { muted: boolean } }
  | { target: 'offscreen'; type: 'OFFSCREEN_SET_FILENAME'; payload: { filename: string } }
  | { target: 'offscreen'; type: 'OFFSCREEN_REVOKE_BLOB'; payload: { blobUrl: string } }

  // Background -> Recorder tab
  | { target: 'recorder'; type: 'RECORDER_STOP' }
  | { target: 'recorder'; type: 'RECORDER_PAUSE' }
  | { target: 'recorder'; type: 'RECORDER_RESUME' }
  | { target: 'recorder'; type: 'RECORDER_DISCARD' }
  | { target: 'recorder'; type: 'RECORDER_SET_MUTE'; payload: { muted: boolean } }
  | { target: 'recorder'; type: 'RECORDER_SET_FILENAME'; payload: { filename: string } }

  // Capture Host -> Background events
  | {
      target: 'background';
      type: 'CAPTURE_STARTED';
      payload: {
        host: 'offscreen' | 'recorder-tab';
        source: CaptureSource;
        filename: string;
        hasAudio: boolean;
        isMuted: boolean;
        warning: string | null;
        startedAt: number;
      };
    }
  | { target: 'background'; type: 'CAPTURE_TICK'; payload: { elapsedMs: number } }
  | {
      target: 'background';
      type: 'CAPTURE_STATE_CHANGED';
      payload: { phase: 'recording' | 'paused' | 'saving'; elapsedMs?: number };
    }
  | {
      target: 'background';
      type: 'CAPTURE_COMPLETED_DOWNLOAD';
      payload: {
        host: 'offscreen' | 'recorder-tab';
        blobUrl: string;
        relativePath: string;
        filename: string;
        saveAs: boolean;
        saveMode: SaveMode;
        durationMs: number;
        sizeBytes: number;
      };
    }
  | {
      target: 'background';
      type: 'CAPTURE_COMPLETED_DIRECT';
      payload: {
        host: 'offscreen' | 'recorder-tab';
        filename: string;
        savedPath: string;
        saveMode: SaveMode;
        durationMs: number;
        sizeBytes: number;
      };
    }
  | {
      target: 'background';
      type: 'CAPTURE_NEEDS_REVIEW';
      payload: {
        host: 'offscreen' | 'recorder-tab';
        pendingId: string;
        reason: PendingReason;
        filename: string;
        durationMs: number;
        sizeBytes: number;
      };
    }
  | {
      target: 'background';
      type: 'CAPTURE_ERROR';
      payload: { host: 'offscreen' | 'recorder-tab'; message: string };
    }
  | { target: 'background'; type: 'CAPTURE_DISCARDED'; payload: { host: 'offscreen' | 'recorder-tab' } }

  // Broadcast -> All UI surfaces
  | { target: 'broadcast'; type: 'SESSION_STATE_UPDATED'; payload: RecordingSessionState };

export interface StateResponse {
  state: RecordingSessionState;
}

export interface ActionResponse {
  ok: boolean;
  error?: string;
}

export async function sendRuntimeMessage<T = unknown>(message: RuntimeMessage): Promise<T | undefined> {
  try {
    return (await chrome.runtime.sendMessage(message)) as T;
  } catch (err) {
    // Expected when broadcast messages have no active listeners (e.g. popup closed)
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes('Receiving end does not exist') ||
      msg.includes('The message port closed before a response was received')
    ) {
      return undefined;
    }
    throw err;
  }
}
