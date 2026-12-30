import { IDLE_SESSION_STATE, STORAGE_KEYS } from '../shared/constants/defaults';
import { addRecentRecording } from '../shared/storage/history-store';
import { getSettings } from '../shared/storage/settings-store';
import {
  sendRuntimeMessage,
  type OpenScreenRecorderPayload,
  type RuntimeMessage,
  type StartTabRecordingPayload,
} from '../shared/types/messages';
import type { CaptureHost, LastSavedInfo, RecordingSessionState } from '../shared/types/recording';
import type { SaveMode } from '../shared/types/settings';
import { isRestrictedTabUrl, renderFilenameTemplate } from '../shared/utils/filename';
import { updateBadge } from './badge-controller';
import { closeOffscreenDocument, ensureOffscreenDocument } from './offscreen-manager';

interface PendingDownloadMeta {
  blobUrl: string;
  host: Exclude<CaptureHost, null>;
  filename: string;
  savedPath: string;
  saveMode: SaveMode;
  durationMs: number;
  sizeBytes: number;
}

const pendingDownloads = new Map<number, PendingDownloadMeta>();
let sessionCache: RecordingSessionState | null = null;
let countdownTimerId: ReturnType<typeof setInterval> | null = null;
let activeCountdownAborted = false;

export async function getSessionState(): Promise<RecordingSessionState> {
  if (sessionCache) return sessionCache;
  try {
    const stored = await chrome.storage.session.get(STORAGE_KEYS.sessionState);
    const value = stored[STORAGE_KEYS.sessionState] as RecordingSessionState | undefined;
    if (value && typeof value === 'object' && typeof value.phase === 'string') {
      sessionCache = value;
      return sessionCache;
    }
  } catch {
    // Fallback to idle if session storage unavailable
  }
  sessionCache = { ...IDLE_SESSION_STATE };
  return sessionCache;
}

async function setSessionState(next: RecordingSessionState): Promise<RecordingSessionState> {
  sessionCache = next;
  try {
    await chrome.storage.session.set({ [STORAGE_KEYS.sessionState]: next });
  } catch {
    // ignore storage write error
  }
  await updateBadge(next);
  await sendRuntimeMessage({
    target: 'broadcast',
    type: 'SESSION_STATE_UPDATED',
    payload: next,
  });
  return next;
}

async function patchSessionState(
  partial: Partial<RecordingSessionState>,
): Promise<RecordingSessionState> {
  const current = await getSessionState();
  return setSessionState({ ...current, ...partial });
}

function clearCountdownTimer(): void {
  if (countdownTimerId !== null) {
    clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
}

async function runCountdown(seconds: number): Promise<boolean> {
  if (seconds <= 0) return true;
  activeCountdownAborted = false;
  let remaining = seconds;

  await patchSessionState({
    phase: 'countdown',
    countdownRemaining: remaining,
    error: null,
    warning: null,
  });

  return new Promise<boolean>((resolve) => {
    clearCountdownTimer();
    countdownTimerId = setInterval(async () => {
      if (activeCountdownAborted) {
        clearCountdownTimer();
        resolve(false);
        return;
      }
      remaining -= 1;
      if (remaining <= 0) {
        clearCountdownTimer();
        resolve(true);
        return;
      }
      await patchSessionState({ countdownRemaining: remaining });
    }, 1000);
  });
}

export async function cancelCountdown(): Promise<void> {
  activeCountdownAborted = true;
  clearCountdownTimer();
  const state = await getSessionState();
  if (state.phase === 'countdown') {
    await patchSessionState({
      ...IDLE_SESSION_STATE,
      lastSaved: state.lastSaved,
    });
  }
}

async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

function requestTabMediaStreamId(tabId: number): Promise<string> {
  return new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (streamId) => {
      if (chrome.runtime.lastError || !streamId) {
        reject(
          new Error(
            chrome.runtime.lastError?.message || 'Could not obtain tab capture stream ID.',
          ),
        );
        return;
      }
      resolve(streamId);
    });
  });
}

export async function startTabRecording(
  payload?: Partial<StartTabRecordingPayload>,
): Promise<{ ok: boolean; error?: string }> {
  const current = await getSessionState();
  if (current.phase !== 'idle') {
    return { ok: false, error: 'ضبط دیگری در حال انجام است.' };
  }

  const settings = await getSettings();
  const tab = await getActiveTab();
  if (!tab?.id) {
    const err = settings.locale === 'en' ? 'No active tab found.' : 'تب فعالی برای ضبط پیدا نشد.';
    await patchSessionState({ error: err });
    return { ok: false, error: err };
  }

  if (isRestrictedTabUrl(tab.url)) {
    const err =
      settings.locale === 'en'
        ? 'This internal browser page cannot be captured directly.'
        : 'این صفحه داخلی مرورگر است و به‌طور مستقیم قابل ضبط نیست.';
    await patchSessionState({ error: err });
    return { ok: false, error: err };
  }

  const tabId = tab.id;
  const tabTitle = tab.title || '';
  const filename =
    payload?.filename?.trim() ||
    renderFilenameTemplate(settings.filenameTemplate, { tabTitle });
  const includeTabAudio = payload?.includeTabAudio ?? settings.includeTabAudio;
  const includeMic = payload?.includeMic ?? settings.includeMic;
  const startMuted = payload?.startMuted ?? settings.startMuted;

  await patchSessionState({
    source: 'tab',
    tabId,
    tabTitle,
    filename,
    includeTabAudio,
    includeMic,
    isMuted: startMuted,
    error: null,
    warning: null,
  });

  if (settings.countdownSeconds > 0) {
    const completed = await runCountdown(settings.countdownSeconds);
    if (!completed) {
      return { ok: false };
    }
  }

  try {
    const streamId = await requestTabMediaStreamId(tabId);
    await ensureOffscreenDocument();
    await patchSessionState({
      captureHost: 'offscreen',
      countdownRemaining: 0,
    });

    await sendRuntimeMessage({
      target: 'offscreen',
      type: 'OFFSCREEN_START',
      payload: {
        streamId,
        tabId,
        tabTitle,
        filename,
        includeTabAudio,
        includeMic,
        startMuted,
        monitorTabAudio: settings.monitorTabAudio,
        settings,
      },
    });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await patchSessionState({
      ...IDLE_SESSION_STATE,
      lastSaved: current.lastSaved,
      error: message,
    });
    await closeOffscreenDocument();
    return { ok: false, error: message };
  }
}

export async function openScreenRecorder(payload?: OpenScreenRecorderPayload): Promise<void> {
  if (payload) {
    await chrome.storage.session.set({ [STORAGE_KEYS.pendingRecorderDraft]: payload });
  }

  const url = chrome.runtime.getURL('recorder.html?mode=screen');
  const existing = await chrome.tabs.query({ url: `${chrome.runtime.getURL('recorder.html')}*` });

  if (existing.length > 0 && existing[0].id) {
    await chrome.tabs.update(existing[0].id, { active: true, url });
    if (existing[0].windowId) {
      await chrome.windows.update(existing[0].windowId, { focused: true });
    }
    return;
  }

  await chrome.tabs.create({ url, active: true });
}

export async function controlActiveRecording(
  action: 'STOP' | 'PAUSE' | 'RESUME' | 'DISCARD',
): Promise<void> {
  const state = await getSessionState();
  if (state.phase === 'countdown' && (action === 'STOP' || action === 'DISCARD')) {
    await cancelCountdown();
    return;
  }
  if (!state.captureHost) return;

  if (state.captureHost === 'offscreen') {
    await sendRuntimeMessage({
      target: 'offscreen',
      type: `OFFSCREEN_${action}` as
        | 'OFFSCREEN_STOP'
        | 'OFFSCREEN_PAUSE'
        | 'OFFSCREEN_RESUME'
        | 'OFFSCREEN_DISCARD',
    });
  } else {
    await sendRuntimeMessage({
      target: 'recorder',
      type: `RECORDER_${action}` as
        | 'RECORDER_STOP'
        | 'RECORDER_PAUSE'
        | 'RECORDER_RESUME'
        | 'RECORDER_DISCARD',
    });
  }
}

export async function setActiveMute(muted: boolean): Promise<void> {
  const state = await getSessionState();
  if (state.phase !== 'recording' && state.phase !== 'paused') return;

  await patchSessionState({ isMuted: muted });
  if (state.captureHost === 'offscreen') {
    await sendRuntimeMessage({
      target: 'offscreen',
      type: 'OFFSCREEN_SET_MUTE',
      payload: { muted },
    });
  } else if (state.captureHost === 'recorder-tab') {
    await sendRuntimeMessage({
      target: 'recorder',
      type: 'RECORDER_SET_MUTE',
      payload: { muted },
    });
  }
}

export async function setActiveFilename(filename: string): Promise<void> {
  const state = await getSessionState();
  await patchSessionState({ filename });
  if (state.captureHost === 'offscreen') {
    await sendRuntimeMessage({
      target: 'offscreen',
      type: 'OFFSCREEN_SET_FILENAME',
      payload: { filename },
    });
  } else if (state.captureHost === 'recorder-tab') {
    await sendRuntimeMessage({
      target: 'recorder',
      type: 'RECORDER_SET_FILENAME',
      payload: { filename },
    });
  }
}

function makeSavedInfo(input: {
  filename: string;
  savedPath: string;
  saveMode: SaveMode;
  durationMs: number;
  sizeBytes: number;
  downloadId?: number;
}): LastSavedInfo {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    filename: input.filename,
    savedPath: input.savedPath,
    saveMode: input.saveMode,
    durationMs: input.durationMs,
    sizeBytes: input.sizeBytes,
    downloadId: input.downloadId,
    createdAt: Date.now(),
  };
}

async function maybeCloseOffscreenAfterHostFinish(host: CaptureHost): Promise<void> {
  if (host !== 'offscreen') return;
  const hasPendingForOffscreen = Array.from(pendingDownloads.values()).some(
    (item) => item.host === 'offscreen',
  );
  if (!hasPendingForOffscreen) {
    await closeOffscreenDocument();
  }
}

export async function handleDownloadChanged(
  delta: chrome.downloads.DownloadDelta,
): Promise<void> {
  const meta = pendingDownloads.get(delta.id);
  if (!meta) return;

  const stateValue = delta.state?.current;
  if (stateValue !== 'complete' && stateValue !== 'interrupted') {
    return;
  }

  pendingDownloads.delete(delta.id);

  // Revoke blob URL in the host that created it
  if (meta.host === 'offscreen') {
    await sendRuntimeMessage({
      target: 'offscreen',
      type: 'OFFSCREEN_REVOKE_BLOB',
      payload: { blobUrl: meta.blobUrl },
    });
  }

  if (stateValue === 'complete') {
    let resolvedPath = meta.savedPath;
    try {
      const items = await chrome.downloads.search({ id: delta.id });
      if (items[0]?.filename) {
        resolvedPath = items[0].filename;
      }
    } catch {
      // keep relative path fallback
    }

    const savedInfo = makeSavedInfo({
      filename: meta.filename,
      savedPath: resolvedPath,
      saveMode: meta.saveMode,
      durationMs: meta.durationMs,
      sizeBytes: meta.sizeBytes,
      downloadId: delta.id,
    });
    await addRecentRecording(savedInfo);
    await patchSessionState({
      ...IDLE_SESSION_STATE,
      lastSaved: savedInfo,
    });
  } else {
    const current = await getSessionState();
    await patchSessionState({
      ...IDLE_SESSION_STATE,
      lastSaved: current.lastSaved,
      error: delta.error?.current === 'USER_CANCELED' ? null : 'ذخیره فایل متوقف شد.',
    });
  }

  await maybeCloseOffscreenAfterHostFinish(meta.host);
}

export async function handleTabRemoved(tabId: number): Promise<void> {
  const state = await getSessionState();
  if (state.captureHost === 'recorder-tab' && state.recorderTabId === tabId) {
    await patchSessionState({
      ...IDLE_SESSION_STATE,
      lastSaved: state.lastSaved,
    });
  }
}

export async function handleCommand(command: string): Promise<void> {
  const state = await getSessionState();
  if (command === 'toggle-recording') {
    if (state.phase === 'idle') {
      await startTabRecording();
    } else if (state.phase === 'countdown') {
      await cancelCountdown();
    } else if (state.phase === 'recording' || state.phase === 'paused') {
      await controlActiveRecording('STOP');
    }
  } else if (command === 'toggle-mute') {
    if (state.phase === 'recording' || state.phase === 'paused') {
      await setActiveMute(!state.isMuted);
    }
  }
}

export async function handleBackgroundMessage(
  message: RuntimeMessage,
  sender: chrome.runtime.MessageSender,
): Promise<unknown> {
  if (message.target !== 'background') return undefined;

  switch (message.type) {
    case 'GET_STATE': {
      return { state: await getSessionState() };
    }
    case 'START_TAB_RECORDING': {
      return startTabRecording(message.payload);
    }
    case 'OPEN_SCREEN_RECORDER': {
      await openScreenRecorder(message.payload);
      return { ok: true };
    }
    case 'STOP_RECORDING': {
      await controlActiveRecording('STOP');
      return { ok: true };
    }
    case 'PAUSE_RECORDING': {
      await controlActiveRecording('PAUSE');
      return { ok: true };
    }
    case 'RESUME_RECORDING': {
      await controlActiveRecording('RESUME');
      return { ok: true };
    }
    case 'DISCARD_RECORDING': {
      await controlActiveRecording('DISCARD');
      return { ok: true };
    }
    case 'CANCEL_COUNTDOWN': {
      await cancelCountdown();
      return { ok: true };
    }
    case 'SET_MUTE': {
      await setActiveMute(message.payload.muted);
      return { ok: true };
    }
    case 'SET_FILENAME': {
      await setActiveFilename(message.payload.filename);
      return { ok: true };
    }
    case 'CLEAR_FEEDBACK': {
      await patchSessionState({ error: null, warning: null });
      return { ok: true };
    }
    case 'SHOW_DOWNLOAD_IN_FOLDER': {
      chrome.downloads.show(message.payload.downloadId);
      return { ok: true };
    }
    case 'REGISTER_RECORDER_TAB': {
      await patchSessionState({
        captureHost: 'recorder-tab',
        recorderTabId: sender.tab?.id ?? null,
        source: message.payload.source,
        tabTitle: message.payload.tabTitle,
        filename: message.payload.filename,
        includeTabAudio: message.payload.includeTabAudio,
        includeMic: message.payload.includeMic,
        isMuted: message.payload.isMuted,
        error: null,
      });
      return { ok: true };
    }
    case 'RECORD_EXTERNAL_SAVE': {
      const savedInfo = makeSavedInfo(message.payload);
      await addRecentRecording(savedInfo);
      await patchSessionState({
        ...IDLE_SESSION_STATE,
        lastSaved: savedInfo,
      });
      return { ok: true };
    }
    case 'CAPTURE_STARTED': {
      await patchSessionState({
        phase: 'recording',
        captureHost: message.payload.host,
        source: message.payload.source,
        filename: message.payload.filename,
        hasAudio: message.payload.hasAudio,
        isMuted: message.payload.isMuted,
        warning: message.payload.warning,
        error: null,
        startedAt: message.payload.startedAt,
        elapsedMs: 0,
        recorderTabId:
          message.payload.host === 'recorder-tab' ? (sender.tab?.id ?? null) : null,
      });
      return { ok: true };
    }
    case 'CAPTURE_TICK': {
      const current = await getSessionState();
      if (current.phase === 'recording') {
        await patchSessionState({ elapsedMs: message.payload.elapsedMs });
      }
      return { ok: true };
    }
    case 'CAPTURE_STATE_CHANGED': {
      const patch: Partial<RecordingSessionState> = { phase: message.payload.phase };
      if (typeof message.payload.elapsedMs === 'number') {
        patch.elapsedMs = message.payload.elapsedMs;
      }
      await patchSessionState(patch);
      return { ok: true };
    }
    case 'CAPTURE_COMPLETED_DOWNLOAD': {
      const { blobUrl, relativePath, filename, saveAs, saveMode, durationMs, sizeBytes, host } =
        message.payload;
      try {
        const downloadId = await chrome.downloads.download({
          url: blobUrl,
          filename: relativePath,
          saveAs,
          conflictAction: 'uniquify',
        });
        pendingDownloads.set(downloadId, {
          blobUrl,
          host,
          filename,
          savedPath: relativePath,
          saveMode,
          durationMs,
          sizeBytes,
        });
        return { ok: true, downloadId };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (host === 'offscreen') {
          await sendRuntimeMessage({
            target: 'offscreen',
            type: 'OFFSCREEN_REVOKE_BLOB',
            payload: { blobUrl },
          });
        }
        const current = await getSessionState();
        await patchSessionState({
          ...IDLE_SESSION_STATE,
          lastSaved: current.lastSaved,
          error: msg,
        });
        await maybeCloseOffscreenAfterHostFinish(host);
        return { ok: false, error: msg };
      }
    }
    case 'CAPTURE_COMPLETED_DIRECT': {
      const savedInfo = makeSavedInfo({
        filename: message.payload.filename,
        savedPath: message.payload.savedPath,
        saveMode: message.payload.saveMode,
        durationMs: message.payload.durationMs,
        sizeBytes: message.payload.sizeBytes,
      });
      await addRecentRecording(savedInfo);
      await patchSessionState({
        ...IDLE_SESSION_STATE,
        lastSaved: savedInfo,
      });
      await maybeCloseOffscreenAfterHostFinish(message.payload.host);
      return { ok: true };
    }
    case 'CAPTURE_NEEDS_REVIEW': {
      const current = await getSessionState();
      await patchSessionState({
        ...IDLE_SESSION_STATE,
        lastSaved: current.lastSaved,
      });
      const reviewUrl = chrome.runtime.getURL(
        `review.html?id=${encodeURIComponent(message.payload.pendingId)}`,
      );
      await chrome.tabs.create({ url: reviewUrl, active: true });
      await maybeCloseOffscreenAfterHostFinish(message.payload.host);
      return { ok: true };
    }
    case 'CAPTURE_ERROR': {
      const current = await getSessionState();
      await patchSessionState({
        ...IDLE_SESSION_STATE,
        lastSaved: current.lastSaved,
        error: message.payload.message,
      });
      await maybeCloseOffscreenAfterHostFinish(message.payload.host);
      return { ok: true };
    }
    case 'CAPTURE_DISCARDED': {
      const current = await getSessionState();
      await patchSessionState({
        ...IDLE_SESSION_STATE,
        lastSaved: current.lastSaved,
      });
      await maybeCloseOffscreenAfterHostFinish(message.payload.host);
      return { ok: true };
    }
    default:
      return undefined;
  }
}
