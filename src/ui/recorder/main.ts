import '../styles';
import './recorder.css';

import { AudioMixer } from '../../core/audio-mixer';
import { MediaRecorderEngine } from '../../core/media-recorder-engine';
import { finalizeAndSaveRecording, stopStreamTracks } from '../../core/save-service';
import { QUALITY_PRESETS, STORAGE_KEYS } from '../../shared/constants/defaults';
import { applyDocumentLocale, getMessages, type TranslationDict } from '../../shared/i18n';
import { getSettings } from '../../shared/storage/settings-store';
import {
  sendRuntimeMessage,
  type OpenScreenRecorderPayload,
  type RuntimeMessage,
} from '../../shared/types/messages';
import type { ExtensionSettings } from '../../shared/types/settings';
import { renderFilenameTemplate } from '../../shared/utils/filename';
import { formatDuration } from '../../shared/utils/format';
import { applyTheme, watchSystemTheme } from '../../shared/utils/theme';
import { escapeHtml } from '../shared/dom';
import { ICONS } from '../shared/icons';

const appEl = document.getElementById('app') as HTMLElement;
const params = new URLSearchParams(window.location.search);
const mode = params.get('mode') === 'mic-permission' ? 'mic-permission' : 'screen';

let settings: ExtensionSettings;
let t: TranslationDict;

let draftFilename = '';
let draftAudio = true;
let draftMic = false;
let isMuted = false;
let isPaused = false;
let phase: 'setup' | 'recording' | 'paused' | 'saving' | 'saved' = 'setup';
let elapsedMs = 0;
let warningMsg = '';
let errorMsg = '';
let savedFilename = '';
let confirmDiscard = false;

let engine: MediaRecorderEngine | null = null;
let mixer: AudioMixer | null = null;
let displayStream: MediaStream | null = null;
let micStream: MediaStream | null = null;
let stopping = false;

function renderMicPermission(status: 'idle' | 'granted' | 'denied' = 'idle'): void {
  appEl.innerHTML = `
    <main class="recorder-page">
      <div class="recorder-card">
        <div class="recorder-header">
          <div class="brand-mark">
            <img src="icons/icon32.png" alt="" />
            <span class="brand-name">${escapeHtml(t.appName)}</span>
          </div>
        </div>

        <div class="recorder-intro">
          <h1>${escapeHtml(t.micHelperTitle)}</h1>
          <p>${escapeHtml(t.micHelperSubtitle)}</p>
        </div>

        ${
          status === 'granted'
            ? `<div class="banner banner-ok" role="status">${escapeHtml(t.micHelperSuccess)}</div>`
            : status === 'denied'
              ? `<div class="banner banner-danger" role="alert">${escapeHtml(t.micHelperError)}</div>`
              : ''
        }

        <button type="button" class="btn btn-primary btn-full" id="btn-request-mic">
          ${ICONS.mic}
          <span>${escapeHtml(t.micHelperButton)}</span>
        </button>
      </div>
    </main>
  `;

  appEl.querySelector('#btn-request-mic')?.addEventListener('click', async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      stopStreamTracks(stream);
      renderMicPermission('granted');
    } catch {
      renderMicPermission('denied');
    }
  });
}

function renderScreenSetup(): void {
  appEl.innerHTML = `
    <main class="recorder-page">
      <div class="recorder-card">
        <div class="recorder-header">
          <div class="brand-mark">
            <img src="icons/icon32.png" alt="" />
            <span class="brand-name">${escapeHtml(t.appName)}</span>
          </div>
          <button type="button" class="icon-btn" id="btn-settings" title="${escapeHtml(t.settings)}" aria-label="${escapeHtml(t.settings)}">
            ${ICONS.settings}
          </button>
        </div>

        <div class="recorder-intro">
          <h1>${escapeHtml(t.recorderTitle)}</h1>
          <p>${escapeHtml(t.recorderSubtitle)}</p>
        </div>

        ${errorMsg ? `<div class="banner banner-danger" role="alert">${escapeHtml(errorMsg)}</div>` : ''}
        ${
          phase === 'saved'
            ? `<div class="banner banner-ok" role="status">${escapeHtml(t.statusSaved)}: <bdi class="ltr-inline">${escapeHtml(savedFilename)}</bdi></div>`
            : ''
        }

        <div class="field">
          <label class="field-label" for="rec-filename">${escapeHtml(t.filenameLabel)}</label>
          <div class="input-wrap">
            <input id="rec-filename" class="text-input" type="text" dir="ltr" value="${escapeHtml(draftFilename)}" placeholder="${escapeHtml(t.filenamePlaceholder)}" />
            <span class="input-suffix">.${escapeHtml(settings.outputFormat)}</span>
          </div>
        </div>

        <div class="rec-rows">
          <div class="rec-row">
            <label for="rec-audio" class="rec-row-label">${ICONS.volume}<span>${escapeHtml(t.systemAudioLabel)}</span></label>
            <label class="switch">
              <input id="rec-audio" type="checkbox" ${draftAudio ? 'checked' : ''} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
          </div>
          <div class="rec-row">
            <label for="rec-mic" class="rec-row-label">${ICONS.mic}<span>${escapeHtml(t.micLabel)}</span></label>
            <label class="switch">
              <input id="rec-mic" type="checkbox" ${draftMic ? 'checked' : ''} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
          </div>
        </div>

        <button type="button" class="btn btn-primary btn-full" id="btn-pick-screen">
          <span class="btn-rec-dot" aria-hidden="true"></span>
          <span>${escapeHtml(t.chooseScreenAndRecord)}</span>
        </button>
      </div>
    </main>
  `;

  appEl.querySelector('#btn-settings')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage();
  });
  appEl.querySelector<HTMLInputElement>('#rec-filename')?.addEventListener('input', (e) => {
    draftFilename = (e.target as HTMLInputElement).value;
  });
  appEl.querySelector<HTMLInputElement>('#rec-audio')?.addEventListener('change', (e) => {
    draftAudio = (e.target as HTMLInputElement).checked;
  });
  appEl.querySelector<HTMLInputElement>('#rec-mic')?.addEventListener('change', (e) => {
    draftMic = (e.target as HTMLInputElement).checked;
  });
  appEl.querySelector('#btn-pick-screen')?.addEventListener('click', () => {
    void startScreenCapture();
  });
}

function renderScreenActive(): void {
  const statusLabel = isPaused ? t.statusPaused : t.statusRecording;

  appEl.innerHTML = `
    <main class="recorder-page">
      <div class="recorder-card">
        <div class="recorder-header">
          <span class="live-status">
            <span class="pulse-dot ${isPaused ? 'is-paused' : ''} ${isMuted ? 'is-muted' : ''}" id="rec-dot"></span>
            <span id="rec-status-text">${escapeHtml(statusLabel)}</span>
          </span>
          <span class="source-pill">${escapeHtml(t.sourceScreen)}</span>
        </div>

        ${warningMsg ? `<div class="banner banner-warn" role="status">${escapeHtml(warningMsg)}</div>` : ''}

        <div class="live-timer tabular" id="rec-timer">
          <bdi class="ltr-inline">${escapeHtml(formatDuration(elapsedMs))}</bdi>
        </div>

        <div class="muted-note" id="rec-muted-note" ${isMuted ? '' : 'hidden'}>
          ${escapeHtml(t.mutedStatus)}
        </div>

        <div class="field">
          <label class="field-label" for="rec-live-name">${escapeHtml(t.filenameLabel)}</label>
          <div class="input-wrap">
            <input id="rec-live-name" class="text-input" type="text" dir="ltr" value="${escapeHtml(draftFilename)}" />
            <span class="input-suffix">.${escapeHtml(settings.outputFormat)}</span>
          </div>
        </div>

        <div class="live-actions">
          <button type="button" class="control-tile ${isMuted ? 'is-muted' : ''}" id="rec-mute" aria-pressed="${isMuted}">
            ${isMuted ? ICONS.volumeOff : ICONS.volume}
            <span>${escapeHtml(isMuted ? t.unmute : t.mute)}</span>
          </button>
          <button type="button" class="control-tile" id="rec-pause">
            ${isPaused ? ICONS.play : ICONS.pause}
            <span>${escapeHtml(isPaused ? t.resume : t.pause)}</span>
          </button>
          <button type="button" class="control-tile ${confirmDiscard ? 'is-danger' : ''}" id="rec-discard">
            ${ICONS.trash}
            <span>${escapeHtml(confirmDiscard ? t.confirmDiscard : t.cancel)}</span>
          </button>
        </div>

        <button type="button" class="btn btn-primary btn-full" id="rec-stop">
          <span class="btn-stop-square" aria-hidden="true"></span>
          <span>${escapeHtml(t.stopAndSave)}</span>
        </button>
      </div>
    </main>
  `;

  appEl.querySelector<HTMLInputElement>('#rec-live-name')?.addEventListener('input', (e) => {
    draftFilename = (e.target as HTMLInputElement).value;
    void sendRuntimeMessage({
      target: 'background',
      type: 'SET_FILENAME',
      payload: { filename: draftFilename },
    });
  });

  appEl.querySelector('#rec-mute')?.addEventListener('click', () => {
    setMute(!isMuted);
    void sendRuntimeMessage({
      target: 'background',
      type: 'SET_MUTE',
      payload: { muted: isMuted },
    });
  });

  appEl.querySelector('#rec-pause')?.addEventListener('click', () => {
    if (isPaused) resumeCapture();
    else pauseCapture();
  });

  appEl.querySelector('#rec-discard')?.addEventListener('click', () => {
    if (!confirmDiscard) {
      confirmDiscard = true;
      updateActiveControls();
      return;
    }
    confirmDiscard = false;
    void discardCapture();
  });

  appEl.querySelector('#rec-stop')?.addEventListener('click', () => {
    void stopCapture();
  });
}

function updateActiveControls(): void {
  const timer = appEl.querySelector('#rec-timer');
  if (timer) {
    timer.innerHTML = `<bdi class="ltr-inline">${escapeHtml(formatDuration(elapsedMs))}</bdi>`;
  }
  const statusText = appEl.querySelector('#rec-status-text');
  if (statusText) statusText.textContent = isPaused ? t.statusPaused : t.statusRecording;

  const dot = appEl.querySelector('#rec-dot');
  if (dot) {
    dot.classList.toggle('is-paused', isPaused);
    dot.classList.toggle('is-muted', isMuted);
  }
  const mutedNote = appEl.querySelector<HTMLElement>('#rec-muted-note');
  if (mutedNote) mutedNote.hidden = !isMuted;

  const muteBtn = appEl.querySelector<HTMLButtonElement>('#rec-mute');
  if (muteBtn) {
    muteBtn.classList.toggle('is-muted', isMuted);
    muteBtn.setAttribute('aria-pressed', String(isMuted));
    muteBtn.innerHTML = `${isMuted ? ICONS.volumeOff : ICONS.volume}<span>${escapeHtml(isMuted ? t.unmute : t.mute)}</span>`;
  }
  const pauseBtn = appEl.querySelector<HTMLButtonElement>('#rec-pause');
  if (pauseBtn) {
    pauseBtn.innerHTML = `${isPaused ? ICONS.play : ICONS.pause}<span>${escapeHtml(isPaused ? t.resume : t.pause)}</span>`;
  }
  const discardBtn = appEl.querySelector<HTMLButtonElement>('#rec-discard');
  if (discardBtn) {
    discardBtn.classList.toggle('is-danger', confirmDiscard);
    const label = discardBtn.querySelector('span');
    if (label) label.textContent = confirmDiscard ? t.confirmDiscard : t.cancel;
  }
}

async function cleanupStreams(): Promise<void> {
  if (mixer) {
    await mixer.dispose();
    mixer = null;
  }
  stopStreamTracks(displayStream);
  displayStream = null;
  stopStreamTracks(micStream);
  micStream = null;
  engine = null;
}

async function startScreenCapture(): Promise<void> {
  errorMsg = '';
  warningMsg = '';
  stopping = false;
  const preset = QUALITY_PRESETS[settings.quality];

  try {
    displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        width: { ideal: preset.maxWidth, max: preset.maxWidth },
        height: { ideal: preset.maxHeight, max: preset.maxHeight },
        frameRate: { ideal: settings.frameRate, max: settings.frameRate },
      },
      audio: draftAudio,
    });
  } catch (err) {
    errorMsg =
      (err as DOMException)?.name === 'NotAllowedError'
        ? t.captureCancelled
        : err instanceof Error
          ? err.message
          : t.genericError;
    renderScreenSetup();
    return;
  }

  const videoTrack = displayStream.getVideoTracks()[0];
  if (!videoTrack) {
    await cleanupStreams();
    errorMsg = t.genericError;
    renderScreenSetup();
    return;
  }

  if (draftMic) {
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
      warningMsg = t.micPermissionDeniedWarning;
    }
  }

  isMuted = settings.startMuted;
  isPaused = false;
  elapsedMs = 0;

  mixer = new AudioMixer({
    displayStream,
    micStream,
    monitorDisplayAudio: false,
    initialMuted: isMuted,
  });
  await mixer.ensureRunning();

  draftFilename =
    draftFilename.trim() || renderFilenameTemplate(settings.filenameTemplate, { tabTitle: 'screen' });

  await sendRuntimeMessage({
    target: 'background',
    type: 'REGISTER_RECORDER_TAB',
    payload: {
      source: 'screen',
      tabTitle: 'Screen',
      filename: draftFilename,
      includeTabAudio: draftAudio,
      includeMic: Boolean(micStream),
      isMuted,
    },
  });

  engine = new MediaRecorderEngine({
    videoTrack,
    audioTrack: mixer.getOutputTrack(),
    quality: settings.quality,
    outputFormat: settings.outputFormat,
    onTick: (ms) => {
      elapsedMs = ms;
      updateActiveControls();
      void sendRuntimeMessage({
        target: 'background',
        type: 'CAPTURE_TICK',
        payload: { elapsedMs: ms },
      });
    },
    onTrackEnded: () => {
      void stopCapture();
    },
  });

  engine.start();
  phase = 'recording';
  renderScreenActive();

  await sendRuntimeMessage({
    target: 'background',
    type: 'CAPTURE_STARTED',
    payload: {
      host: 'recorder-tab',
      source: 'screen',
      filename: draftFilename,
      hasAudio: mixer.hasAudio,
      isMuted,
      warning: warningMsg || null,
      startedAt: engine.startTimestamp,
    },
  });
}

function setMute(muted: boolean): void {
  isMuted = muted;
  mixer?.setMuted(muted);
  updateActiveControls();
}

function pauseCapture(): void {
  if (!engine || isPaused) return;
  engine.pause();
  isPaused = true;
  phase = 'paused';
  updateActiveControls();
  void sendRuntimeMessage({
    target: 'background',
    type: 'CAPTURE_STATE_CHANGED',
    payload: { phase: 'paused', elapsedMs: engine.getElapsedMs() },
  });
}

function resumeCapture(): void {
  if (!engine || !isPaused) return;
  engine.resume();
  isPaused = false;
  phase = 'recording';
  updateActiveControls();
  void sendRuntimeMessage({
    target: 'background',
    type: 'CAPTURE_STATE_CHANGED',
    payload: { phase: 'recording', elapsedMs: engine.getElapsedMs() },
  });
}

async function stopCapture(): Promise<void> {
  if (!engine || stopping) return;
  stopping = true;
  phase = 'saving';

  await sendRuntimeMessage({
    target: 'background',
    type: 'CAPTURE_STATE_CHANGED',
    payload: { phase: 'saving', elapsedMs: engine.getElapsedMs() },
  });

  try {
    const result = await engine.stop();
    await cleanupStreams();

    const outcome = await finalizeAndSaveRecording({
      blob: result.blob,
      mimeType: result.mimeType,
      durationMs: result.durationMs,
      filename: draftFilename,
      settings,
    });

    if (outcome.outcome === 'download-blob') {
      savedFilename = outcome.filename;
      await sendRuntimeMessage({
        target: 'background',
        type: 'CAPTURE_COMPLETED_DOWNLOAD',
        payload: {
          host: 'recorder-tab',
          blobUrl: outcome.blobUrl,
          relativePath: outcome.relativePath,
          filename: outcome.filename,
          saveAs: outcome.saveAs,
          saveMode: settings.saveMode,
          durationMs: result.durationMs,
          sizeBytes: outcome.sizeBytes,
        },
      });
      phase = 'saved';
      draftFilename = renderFilenameTemplate(settings.filenameTemplate, { tabTitle: 'screen' });
      renderScreenSetup();
    } else if (outcome.outcome === 'saved-direct') {
      savedFilename = outcome.filename;
      await sendRuntimeMessage({
        target: 'background',
        type: 'CAPTURE_COMPLETED_DIRECT',
        payload: {
          host: 'recorder-tab',
          filename: outcome.filename,
          savedPath: outcome.savedPath,
          saveMode: settings.saveMode,
          durationMs: result.durationMs,
          sizeBytes: outcome.sizeBytes,
        },
      });
      phase = 'saved';
      draftFilename = renderFilenameTemplate(settings.filenameTemplate, { tabTitle: 'screen' });
      renderScreenSetup();
    } else {
      await sendRuntimeMessage({
        target: 'background',
        type: 'CAPTURE_NEEDS_REVIEW',
        payload: {
          host: 'recorder-tab',
          pendingId: outcome.pendingId,
          reason: outcome.reason,
          filename: outcome.filename,
          durationMs: result.durationMs,
          sizeBytes: outcome.sizeBytes,
        },
      });
      phase = 'setup';
      draftFilename = renderFilenameTemplate(settings.filenameTemplate, { tabTitle: 'screen' });
      renderScreenSetup();
    }
  } catch (err) {
    await cleanupStreams();
    errorMsg = err instanceof Error ? err.message : t.genericError;
    phase = 'setup';
    renderScreenSetup();
    await sendRuntimeMessage({
      target: 'background',
      type: 'CAPTURE_ERROR',
      payload: { host: 'recorder-tab', message: errorMsg },
    });
  } finally {
    stopping = false;
  }
}

async function discardCapture(): Promise<void> {
  if (!engine) return;
  stopping = true;
  engine.discard();
  await cleanupStreams();
  phase = 'setup';
  isPaused = false;
  elapsedMs = 0;
  stopping = false;
  renderScreenSetup();
  await sendRuntimeMessage({
    target: 'background',
    type: 'CAPTURE_DISCARDED',
    payload: { host: 'recorder-tab' },
  });
}

async function init(): Promise<void> {
  settings = await getSettings();
  t = getMessages(settings.locale);
  applyDocumentLocale(settings.locale);
  applyTheme(settings.theme);
  watchSystemTheme(() => settings.theme);

  if (mode === 'mic-permission') {
    document.title = t.micHelperTitle;
    renderMicPermission('idle');
    return;
  }

  document.title = `${t.recorderTitle} — ${t.appName}`;

  draftAudio = settings.includeTabAudio;
  draftMic = settings.includeMic;
  draftFilename = renderFilenameTemplate(settings.filenameTemplate, { tabTitle: 'screen' });

  try {
    const stored = await chrome.storage.session.get(STORAGE_KEYS.pendingRecorderDraft);
    const draft = stored[STORAGE_KEYS.pendingRecorderDraft] as OpenScreenRecorderPayload | undefined;
    if (draft) {
      if (draft.filename) draftFilename = draft.filename;
      if (typeof draft.includeTabAudio === 'boolean') draftAudio = draft.includeTabAudio;
      if (typeof draft.includeMic === 'boolean') draftMic = draft.includeMic;
      await chrome.storage.session.remove(STORAGE_KEYS.pendingRecorderDraft);
    }
  } catch {
    // ignore session draft errors
  }

  renderScreenSetup();

  chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
    if (!message || message.target !== 'recorder') return;
    switch (message.type) {
      case 'RECORDER_STOP':
        void stopCapture();
        break;
      case 'RECORDER_PAUSE':
        pauseCapture();
        break;
      case 'RECORDER_RESUME':
        resumeCapture();
        break;
      case 'RECORDER_DISCARD':
        void discardCapture();
        break;
      case 'RECORDER_SET_MUTE':
        setMute(message.payload.muted);
        break;
      case 'RECORDER_SET_FILENAME': {
        draftFilename = message.payload.filename;
        const input = appEl.querySelector<HTMLInputElement>('#rec-live-name');
        if (input && input.value !== draftFilename) {
          input.value = draftFilename;
        }
        break;
      }
    }
  });
}

void init();
