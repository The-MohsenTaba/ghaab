import type { ExtensionSettings } from '../types/settings';
import type { QualityPresetSpec, RecordingSessionState } from '../types/recording';

export const SETTINGS_SCHEMA_VERSION = 1;

export const STORAGE_KEYS = {
  settings: 'ghab:settings',
  history: 'ghab:history',
  sessionState: 'ghab:session',
  pendingRecorderDraft: 'ghab:recorderDraft',
} as const;

export const DEFAULT_SETTINGS: ExtensionSettings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  defaultSource: 'tab',
  saveMode: 'downloads-subfolder',
  subfolderPath: 'Ghab',
  customFolderName: '',
  filenameTemplate: 'ghab-{date}-{time}',
  reviewBeforeSave: false,
  includeTabAudio: true,
  includeMic: false,
  startMuted: false,
  monitorTabAudio: true,
  quality: 'standard',
  frameRate: 30,
  countdownSeconds: 0,
  theme: 'system',
  locale: 'fa',
};

export const IDLE_SESSION_STATE: RecordingSessionState = {
  phase: 'idle',
  source: 'tab',
  captureHost: null,
  tabId: null,
  tabTitle: '',
  recorderTabId: null,
  filename: '',
  isMuted: false,
  hasAudio: false,
  includeTabAudio: true,
  includeMic: false,
  startedAt: null,
  elapsedMs: 0,
  countdownRemaining: 0,
  warning: null,
  error: null,
  lastSaved: null,
};

export const QUALITY_PRESETS: Record<ExtensionSettings['quality'], QualityPresetSpec> = {
  compact: {
    id: 'compact',
    maxWidth: 1280,
    maxHeight: 720,
    videoBitsPerSecond: 2_500_000,
    audioBitsPerSecond: 96_000,
  },
  standard: {
    id: 'standard',
    maxWidth: 1920,
    maxHeight: 1080,
    videoBitsPerSecond: 5_000_000,
    audioBitsPerSecond: 128_000,
  },
  high: {
    id: 'high',
    maxWidth: 3840,
    maxHeight: 2160,
    videoBitsPerSecond: 8_000_000,
    audioBitsPerSecond: 192_000,
  },
};

export const PREFERRED_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

export const MAX_RECENT_RECORDINGS = 10;
export const MAX_PENDING_AGE_MS = 24 * 60 * 60 * 1000;
