import type { CaptureSource, SaveMode } from './settings';

export type RecordingPhase = 'idle' | 'countdown' | 'recording' | 'paused' | 'saving';

export type CaptureHost = 'offscreen' | 'recorder-tab' | null;

export interface LastSavedInfo {
  id: string;
  filename: string;
  savedPath: string;
  downloadId?: number;
  saveMode: SaveMode;
  durationMs: number;
  sizeBytes: number;
  createdAt: number;
}

export interface RecordingSessionState {
  phase: RecordingPhase;
  source: CaptureSource;
  captureHost: CaptureHost;
  tabId: number | null;
  tabTitle: string;
  recorderTabId: number | null;
  filename: string;
  isMuted: boolean;
  hasAudio: boolean;
  includeTabAudio: boolean;
  includeMic: boolean;
  startedAt: number | null;
  elapsedMs: number;
  countdownRemaining: number;
  warning: string | null;
  error: string | null;
  lastSaved: LastSavedInfo | null;
}

export interface RecentRecording extends LastSavedInfo {}

export type PendingReason = 'review' | 'folder-permission';

export interface PendingRecording {
  id: string;
  blob: Blob;
  filename: string;
  mimeType: string;
  durationMs: number;
  sizeBytes: number;
  createdAt: number;
  reason: PendingReason;
}

export interface QualityPresetSpec {
  id: 'standard' | 'compact' | 'high';
  maxWidth: number;
  maxHeight: number;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
}
