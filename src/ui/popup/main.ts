import '../styles';
import './popup.css';

import { IDLE_SESSION_STATE } from '../../shared/constants/defaults';
import { applyDocumentLocale, getMessages, type TranslationDict } from '../../shared/i18n';
import { getRecentRecordings } from '../../shared/storage/history-store';
import { getSettings, onSettingsChanged } from '../../shared/storage/settings-store';
import {
  sendRuntimeMessage,
  type ActionResponse,
  type RuntimeMessage,
  type StateResponse,
} from '../../shared/types/messages';
import type { RecentRecording, RecordingSessionState } from '../../shared/types/recording';
import type { CaptureSource, ExtensionSettings } from '../../shared/types/settings';
import { isRestrictedTabUrl, renderFilenameTemplate } from '../../shared/utils/filename';
import { formatBytes, formatDuration } from '../../shared/utils/format';
import { applyTheme, watchSystemTheme } from '../../shared/utils/theme';
import { escapeHtml, openExtensionPage, queryMicrophonePermissionState } from '../shared/dom';
import { ICONS } from '../shared/icons';

const appEl = document.getElementById('app') as HTMLElement;

let settings: ExtensionSettings;
let t: TranslationDict;
let session: RecordingSessionState = { ...IDLE_SESSION_STATE };
let recent: RecentRecording[] = [];
let activeTabUrl = '';
let activeTabTitle = '';
let selectedSource: CaptureSource = 'tab';
let draftFilename = '';
let draftTabAudio = true;
let draftMic = false;
let micPermission: 'granted' | 'denied' | 'prompt' = 'prompt';
let confirmDiscard = false;
let lastRenderedMode = '';
let renameDebounceTimer: number | null = null;
let lastSavedDismissedId = '';

function getSavePathSummary(): string {
  if (settings.saveMode === 'save-as') {
    return t.saveModeSaveAs;
  }
  if (settings.saveMode === 'custom-folder') {
    return settings.customFolderName || t.customFolderNotSet;
  }
  return settings.subfolderPath ? `Downloads/${settings.subfolderPath}` : 'Downloads';
}

function getHeaderHtml(): string {
  return `
    <header class="popup-header">
      <div class="brand-mark">
        <img src="icons/icon32.png" alt="" />
        <span class="brand-name">${escapeHtml(t.appName)}</span>
      </div>
      <button type="button" class="icon-btn" id="btn-open-settings" title="${escapeHtml(t.settings)}" aria-label="${escapeHtml(t.settings)}">
        ${ICONS.settings}
      </button>
    </header>
  `;
}

function renderFeedbackHtml(): string {
  const parts: string[] = [];
  if (session.error) {
    parts.push(`
      <div class="banner banner-danger" role="alert">
        <div class="banner-row">
          <span>${escapeHtml(session.error)}</span>
          <button type="button" class="btn-ghost" id="btn-clear-feedback">${escapeHtml(t.close)}</button>
        </div>
      </div>
    `);
  }
  if (session.warning) {
    parts.push(`
      <div class="banner banner-warn" role="status">
        <span>${escapeHtml(session.warning)}</span>
      </div>
    `);
  }
  if (
    session.phase === 'idle' &&
    session.lastSaved &&
    session.lastSaved.id !== lastSavedDismissedId
  ) {
    const saved = session.lastSaved;
    parts.push(`
      <div class="banner banner-ok" role="status">
        <div class="banner-row">
          <span>${escapeHtml(t.statusSaved)}: <bdi class="ltr-inline">${escapeHtml(saved.filename)}</bdi></span>
          ${
            saved.downloadId
              ? `<button type="button" class="banner-link" id="btn-show-saved" data-download-id="${saved.downloadId}">${escapeHtml(t.showInFolder)}</button>`
              : ''
          }
        </div>
      </div>
    `);
  }
  return parts.join('');
}

function renderIdle(): void {
  const restricted = selectedSource === 'tab' && isRestrictedTabUrl(activeTabUrl);
  const pathSummary = getSavePathSummary();
  const isPathLtr = settings.saveMode === 'downloads-subfolder' || Boolean(settings.customFolderName);
  const latest = recent[0];
  const audioRowTitle = selectedSource === 'tab' ? t.tabAudioLabel : t.systemAudioLabel;

  appEl.innerHTML = `
    <div class="popup-shell">
      ${getHeaderHtml()}
      <main class="popup-body">
        ${renderFeedbackHtml()}

        <div class="segmented" role="tablist" aria-label="${escapeHtml(t.appSubtitle)}">
          <button type="button" role="tab" aria-selected="${selectedSource === 'tab'}" class="segmented-item ${selectedSource === 'tab' ? 'is-active' : ''}" data-source="tab">
            ${ICONS.tab}
            <span>${escapeHtml(t.sourceTab)}</span>
          </button>
          <button type="button" role="tab" aria-selected="${selectedSource === 'screen'}" class="segmented-item ${selectedSource === 'screen' ? 'is-active' : ''}" data-source="screen">
            ${ICONS.monitor}
            <span>${escapeHtml(t.sourceScreen)}</span>
          </button>
        </div>

        ${
          restricted
            ? `
          <div class="banner banner-warn" role="status">
            <span>${escapeHtml(t.restrictedTabWarning)}</span>
            <button type="button" class="banner-link" id="btn-switch-screen">${escapeHtml(t.switchToScreenMode)}</button>
          </div>
        `
            : ''
        }

        <div class="field">
          <label class="field-label" for="input-filename">${escapeHtml(t.filenameLabel)}</label>
          <div class="input-wrap">
            <input
              id="input-filename"
              class="text-input"
              type="text"
              dir="ltr"
              autocomplete="off"
              spellcheck="false"
              placeholder="${escapeHtml(t.filenamePlaceholder)}"
              value="${escapeHtml(draftFilename)}"
            />
            <span class="input-suffix">.${escapeHtml(settings.outputFormat)}</span>
          </div>
        </div>

        <div class="rows">
          <div class="row">
            <div class="row-info">
              <span class="row-icon">${ICONS.volume}</span>
              <label for="toggle-tab-audio" class="row-title">${escapeHtml(audioRowTitle)}</label>
            </div>
            <label class="switch">
              <input id="toggle-tab-audio" type="checkbox" ${draftTabAudio ? 'checked' : ''} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
          </div>

          <div class="row">
            <div class="row-info">
              <span class="row-icon">${ICONS.mic}</span>
              <div class="row-text">
                <label for="toggle-mic" class="row-title">${escapeHtml(t.micLabel)}</label>
                ${
                    draftMic && micPermission !== 'granted'
                      ? `<button type="button" class="inline-link inline-link-flush" id="btn-grant-mic">${escapeHtml(t.micPermissionGrant)}</button>`
                      : ''
                }
              </div>
            </div>
            <label class="switch">
              <input id="toggle-mic" type="checkbox" ${draftMic ? 'checked' : ''} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
          </div>

          <div class="row">
            <div class="row-info">
              <span class="row-icon">${ICONS.folder}</span>
              <div class="row-text">
                <span class="row-title">${escapeHtml(t.savePathLabel)}</span>
                <span class="row-meta">${isPathLtr ? `<bdi class="ltr-inline">${escapeHtml(pathSummary)}</bdi>` : escapeHtml(pathSummary)}</span>
              </div>
            </div>
            <div class="row-end">
              <button type="button" class="inline-link" id="btn-change-path">${escapeHtml(t.change)}</button>
            </div>
          </div>
        </div>

        <button type="button" class="btn btn-primary btn-full" id="btn-start" ${restricted ? 'disabled' : ''}>
          <span class="btn-rec-dot" aria-hidden="true"></span>
          <span>${escapeHtml(selectedSource === 'tab' ? t.startRecording : t.chooseScreenAndRecord)}</span>
        </button>

        ${
          latest && (!session.lastSaved || session.lastSaved.id !== latest.id || latest.id === lastSavedDismissedId)
            ? `
          <div class="recent-strip">
            <div class="recent-info">
              <span class="recent-label">${escapeHtml(t.lastRecording)}</span>
              <span class="recent-name"><bdi class="ltr-inline">${escapeHtml(latest.filename)}</bdi></span>
              <span class="recent-meta tabular">
                <bdi class="ltr-inline">${escapeHtml(formatDuration(latest.durationMs))}</bdi> · <bdi class="ltr-inline">${escapeHtml(formatBytes(latest.sizeBytes))}</bdi>
              </span>
            </div>
            ${
              latest.downloadId
                ? `<button type="button" class="btn btn-ghost" id="btn-show-latest" data-download-id="${latest.downloadId}">${escapeHtml(t.showInFolder)}</button>`
                : ''
            }
          </div>
        `
            : ''
        }
      </main>
    </div>
  `;

  bindCommonEvents();

  appEl.querySelectorAll<HTMLButtonElement>('[data-source]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.source as CaptureSource;
      if (next !== selectedSource) {
        selectedSource = next;
        render(true);
      }
    });
  });

  appEl.querySelector('#btn-switch-screen')?.addEventListener('click', () => {
    selectedSource = 'screen';
    render(true);
  });

  appEl.querySelector<HTMLInputElement>('#input-filename')?.addEventListener('input', (e) => {
    draftFilename = (e.target as HTMLInputElement).value;
  });

  appEl.querySelector<HTMLInputElement>('#toggle-tab-audio')?.addEventListener('change', (e) => {
    draftTabAudio = (e.target as HTMLInputElement).checked;
  });

  appEl.querySelector<HTMLInputElement>('#toggle-mic')?.addEventListener('change', (e) => {
    draftMic = (e.target as HTMLInputElement).checked;
    render(true);
  });

  appEl.querySelector('#btn-grant-mic')?.addEventListener('click', () => {
    openExtensionPage('recorder.html?mode=mic-permission');
  });

  appEl.querySelector('#btn-change-path')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage();
  });

  appEl.querySelector('#btn-show-latest')?.addEventListener('click', (e) => {
    const id = Number((e.currentTarget as HTMLElement).dataset.downloadId);
    if (Number.isFinite(id)) {
      void sendRuntimeMessage({
        target: 'background',
        type: 'SHOW_DOWNLOAD_IN_FOLDER',
        payload: { downloadId: id },
      });
    }
  });

  appEl.querySelector('#btn-start')?.addEventListener('click', () => {
    void handleStartClick();
  });
}

function renderCountdown(): void {
  appEl.innerHTML = `
    <div class="popup-shell">
      ${getHeaderHtml()}
      <main class="popup-body">
        <div class="countdown-view" role="status" aria-live="polite">
          <div class="countdown-number tabular" id="countdown-num"><bdi class="ltr-inline">${session.countdownRemaining}</bdi></div>
          <div class="countdown-label">${escapeHtml(t.statusCountdown)}</div>
          <button type="button" class="btn btn-secondary" id="btn-cancel-countdown">${escapeHtml(t.cancel)}</button>
        </div>
      </main>
    </div>
  `;

  bindCommonEvents();
  appEl.querySelector('#btn-cancel-countdown')?.addEventListener('click', () => {
    void sendRuntimeMessage({ target: 'background', type: 'CANCEL_COUNTDOWN' });
  });
}

function renderActive(): void {
  const isPaused = session.phase === 'paused';
  const sourceLabel = session.source === 'tab' ? t.sourceTab : t.sourceScreen;
  const statusLabel = isPaused ? t.statusPaused : t.statusRecording;

  appEl.innerHTML = `
    <div class="popup-shell">
      ${getHeaderHtml()}
      <main class="popup-body">
        ${renderFeedbackHtml()}
        <section class="active-panel">
          <div class="active-status-row">
            <span class="active-badge">
              <span class="pulse-dot ${isPaused ? 'is-paused' : ''} ${session.isMuted ? 'is-muted' : ''}" id="active-dot" aria-hidden="true"></span>
              <span id="active-status-label">${escapeHtml(statusLabel)}</span>
            </span>
            <span class="source-pill">${escapeHtml(sourceLabel)}</span>
          </div>

          <div class="timer-display tabular" id="active-timer" aria-live="off">
            <bdi class="ltr-inline">${escapeHtml(formatDuration(session.elapsedMs))}</bdi>
          </div>

          <div class="muted-note" id="active-muted-note" ${session.isMuted ? '' : 'hidden'}>
            ${escapeHtml(t.mutedStatus)}
          </div>

          <div class="field">
            <label class="field-label" for="input-live-filename">${escapeHtml(t.filenameLabel)}</label>
            <div class="input-wrap">
              <input
                id="input-live-filename"
                class="text-input"
                type="text"
                dir="ltr"
                autocomplete="off"
                spellcheck="false"
                value="${escapeHtml(session.filename)}"
              />
              <span class="input-suffix">.${escapeHtml(settings.outputFormat)}</span>
            </div>
            <span class="hint-text">${escapeHtml(t.liveRenameHint)}</span>
          </div>

          <div class="controls-grid">
            <button
              type="button"
              class="control-tile ${session.isMuted ? 'is-muted' : ''}"
              id="btn-mute"
              aria-pressed="${session.isMuted}"
            >
              ${session.isMuted ? ICONS.volumeOff : ICONS.volume}
              <span id="btn-mute-label">${escapeHtml(session.isMuted ? t.unmute : t.mute)}</span>
            </button>

            <button type="button" class="control-tile" id="btn-pause">
              ${isPaused ? ICONS.play : ICONS.pause}
              <span id="btn-pause-label">${escapeHtml(isPaused ? t.resume : t.pause)}</span>
            </button>

            <button type="button" class="control-tile ${confirmDiscard ? 'is-danger' : ''}" id="btn-discard">
              ${ICONS.trash}
              <span id="btn-discard-label">${escapeHtml(confirmDiscard ? t.confirmDiscard : t.cancel)}</span>
            </button>
          </div>

          <button type="button" class="btn btn-primary btn-full" id="btn-stop">
            <span class="btn-stop-square" aria-hidden="true"></span>
            <span>${escapeHtml(t.stopAndSave)}</span>
          </button>
        </section>
      </main>
    </div>
  `;

  bindCommonEvents();

  appEl.querySelector<HTMLInputElement>('#input-live-filename')?.addEventListener('input', (e) => {
    const value = (e.target as HTMLInputElement).value;
    if (renameDebounceTimer !== null) {
      window.clearTimeout(renameDebounceTimer);
    }
    renameDebounceTimer = window.setTimeout(() => {
      void sendRuntimeMessage({
        target: 'background',
        type: 'SET_FILENAME',
        payload: { filename: value },
      });
    }, 180);
  });

  appEl.querySelector('#btn-mute')?.addEventListener('click', () => {
    void sendRuntimeMessage({
      target: 'background',
      type: 'SET_MUTE',
      payload: { muted: !session.isMuted },
    });
  });

  appEl.querySelector('#btn-pause')?.addEventListener('click', () => {
    void sendRuntimeMessage({
      target: 'background',
      type: session.phase === 'paused' ? 'RESUME_RECORDING' : 'PAUSE_RECORDING',
    });
  });

  appEl.querySelector('#btn-discard')?.addEventListener('click', () => {
    if (!confirmDiscard) {
      confirmDiscard = true;
      updateActiveDom();
      window.setTimeout(() => {
        if (confirmDiscard) {
          confirmDiscard = false;
          updateActiveDom();
        }
      }, 3000);
      return;
    }
    confirmDiscard = false;
    void sendRuntimeMessage({ target: 'background', type: 'DISCARD_RECORDING' });
  });

  appEl.querySelector('#btn-stop')?.addEventListener('click', () => {
    void sendRuntimeMessage({ target: 'background', type: 'STOP_RECORDING' });
  });
}

function updateActiveDom(): void {
  const isPaused = session.phase === 'paused';
  const timerEl = appEl.querySelector('#active-timer');
  if (timerEl) {
    timerEl.innerHTML = `<bdi class="ltr-inline">${escapeHtml(formatDuration(session.elapsedMs))}</bdi>`;
  }

  const statusLabelEl = appEl.querySelector('#active-status-label');
  if (statusLabelEl) {
    statusLabelEl.textContent = isPaused ? t.statusPaused : t.statusRecording;
  }

  const dotEl = appEl.querySelector('#active-dot');
  if (dotEl) {
    dotEl.classList.toggle('is-paused', isPaused);
    dotEl.classList.toggle('is-muted', session.isMuted);
  }

  const mutedNoteEl = appEl.querySelector<HTMLElement>('#active-muted-note');
  if (mutedNoteEl) {
    mutedNoteEl.hidden = !session.isMuted;
  }

  const muteBtn = appEl.querySelector<HTMLButtonElement>('#btn-mute');
  if (muteBtn) {
    muteBtn.classList.toggle('is-muted', session.isMuted);
    muteBtn.setAttribute('aria-pressed', String(session.isMuted));
    muteBtn.innerHTML = `${session.isMuted ? ICONS.volumeOff : ICONS.volume}<span id="btn-mute-label">${escapeHtml(session.isMuted ? t.unmute : t.mute)}</span>`;
  }

  const pauseBtn = appEl.querySelector<HTMLButtonElement>('#btn-pause');
  if (pauseBtn) {
    pauseBtn.innerHTML = `${isPaused ? ICONS.play : ICONS.pause}<span id="btn-pause-label">${escapeHtml(isPaused ? t.resume : t.pause)}</span>`;
  }

  const discardBtn = appEl.querySelector<HTMLButtonElement>('#btn-discard');
  if (discardBtn) {
    discardBtn.classList.toggle('is-danger', confirmDiscard);
    const labelEl = discardBtn.querySelector('#btn-discard-label');
    if (labelEl) {
      labelEl.textContent = confirmDiscard ? t.confirmDiscard : t.cancel;
    }
  }
}

function renderSaving(): void {
  appEl.innerHTML = `
    <div class="popup-shell">
      ${getHeaderHtml()}
      <main class="popup-body">
        <div class="saving-view" role="status" aria-live="polite">
          <span>${escapeHtml(t.statusSaving)}</span>
        </div>
      </main>
    </div>
  `;
  bindCommonEvents();
}

function bindCommonEvents(): void {
  appEl.querySelector('#btn-open-settings')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage();
  });

  appEl.querySelector('#btn-clear-feedback')?.addEventListener('click', () => {
    if (session.lastSaved) lastSavedDismissedId = session.lastSaved.id;
    void sendRuntimeMessage({ target: 'background', type: 'CLEAR_FEEDBACK' });
  });

  appEl.querySelector('#btn-show-saved')?.addEventListener('click', (e) => {
    const id = Number((e.currentTarget as HTMLElement).dataset.downloadId);
    if (Number.isFinite(id)) {
      void sendRuntimeMessage({
        target: 'background',
        type: 'SHOW_DOWNLOAD_IN_FOLDER',
        payload: { downloadId: id },
      });
    }
  });
}

function render(force = false): void {
  const mode =
    session.phase === 'recording' || session.phase === 'paused' ? 'active' : session.phase;

  // Avoid tearing down focused inputs during 1s timer ticks
  if (!force && mode === 'active' && lastRenderedMode === 'active') {
    updateActiveDom();
    return;
  }

  if (!force && mode === 'countdown' && lastRenderedMode === 'countdown') {
    const numEl = appEl.querySelector('#countdown-num');
    if (numEl) {
      numEl.innerHTML = `<bdi class="ltr-inline">${session.countdownRemaining}</bdi>`;
      return;
    }
  }

  lastRenderedMode = mode;
  if (mode === 'idle') {
    renderIdle();
  } else if (mode === 'countdown') {
    renderCountdown();
  } else if (mode === 'active') {
    renderActive();
  } else {
    renderSaving();
  }
}

async function handleStartClick(): Promise<void> {
  const filename =
    draftFilename.trim() ||
    renderFilenameTemplate(settings.filenameTemplate, { tabTitle: activeTabTitle });

  if (selectedSource === 'screen') {
    await sendRuntimeMessage({
      target: 'background',
      type: 'OPEN_SCREEN_RECORDER',
      payload: {
        filename,
        includeTabAudio: draftTabAudio,
        includeMic: draftMic,
        startMuted: settings.startMuted,
      },
    });
    window.close();
    return;
  }

  const res = await sendRuntimeMessage<ActionResponse>({
    target: 'background',
    type: 'START_TAB_RECORDING',
    payload: {
      filename,
      includeTabAudio: draftTabAudio,
      includeMic: draftMic,
      startMuted: settings.startMuted,
    },
  });

  if (res && !res.ok && res.error) {
    session = { ...session, error: res.error };
    render(true);
  }
}

async function init(): Promise<void> {
  settings = await getSettings();
  t = getMessages(settings.locale);
  applyDocumentLocale(settings.locale);
  applyTheme(settings.theme);
  watchSystemTheme(() => settings.theme);

  selectedSource = settings.defaultSource;
  draftTabAudio = settings.includeTabAudio;
  draftMic = settings.includeMic;

  const [tabs, stateRes, recentItems, micState] = await Promise.all([
    chrome.tabs.query({ active: true, currentWindow: true }),
    sendRuntimeMessage<StateResponse>({ target: 'background', type: 'GET_STATE' }),
    getRecentRecordings(),
    queryMicrophonePermissionState(),
  ]);

  const tab = tabs[0];
  activeTabUrl = tab?.url || '';
  activeTabTitle = tab?.title || '';
  micPermission = micState;
  recent = recentItems;
  if (stateRes?.state) {
    session = stateRes.state;
  }

  draftFilename = renderFilenameTemplate(settings.filenameTemplate, {
    tabTitle: activeTabTitle,
  });

  render(true);

  chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
    if (message?.target === 'broadcast' && message.type === 'SESSION_STATE_UPDATED') {
      const prevPhase = session.phase;
      session = message.payload;
      if (prevPhase !== 'idle' && session.phase === 'idle') {
        void getRecentRecordings().then((list) => {
          recent = list;
          draftFilename = renderFilenameTemplate(settings.filenameTemplate, {
            tabTitle: activeTabTitle,
          });
          render(true);
        });
        return;
      }
      render(false);
    }
  });

  onSettingsChanged((next) => {
    settings = next;
    t = getMessages(next.locale);
    applyDocumentLocale(next.locale);
    applyTheme(next.theme);
    render(true);
  });
}

void init();
