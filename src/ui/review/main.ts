import '../styles';
import './review.css';

import {
  ensureDirectoryPermission,
  writeBlobToDirectory,
} from '../../core/save-service';
import { applyDocumentLocale, getMessages, type TranslationDict } from '../../shared/i18n';
import {
  deletePendingRecording,
  getDirectoryHandle,
  getPendingRecording,
  pruneOldPendingRecordings,
} from '../../shared/storage/idb-store';
import { getSettings } from '../../shared/storage/settings-store';
import { sendRuntimeMessage } from '../../shared/types/messages';
import type { PendingRecording } from '../../shared/types/recording';
import type { ExtensionSettings } from '../../shared/types/settings';
import {
  buildRelativeDownloadPath,
  extensionFromMimeType,
  sanitizeFilename,
} from '../../shared/utils/filename';
import { formatBytes, formatDuration } from '../../shared/utils/format';
import { applyTheme, watchSystemTheme } from '../../shared/utils/theme';
import { escapeHtml } from '../shared/dom';
import { ICONS } from '../shared/icons';

const appEl = document.getElementById('app') as HTMLElement;
const params = new URLSearchParams(window.location.search);
const pendingId = params.get('id') || '';

let settings: ExtensionSettings;
let t: TranslationDict;
let record: PendingRecording | null = null;
let dirHandle: FileSystemDirectoryHandle | null = null;
let previewUrl = '';
let draftName = '';
let feedback: { kind: 'ok' | 'danger'; text: string } | null = null;
let busy = false;

function revokePreview(): void {
  if (previewUrl) {
    try {
      URL.revokeObjectURL(previewUrl);
    } catch {
      // ignore
    }
    previewUrl = '';
  }
}

function getCleanName(): string {
  const ext = extensionFromMimeType(record?.mimeType || 'video/webm');
  return sanitizeFilename(draftName, record?.filename || 'ghab-recording', ext);
}

function renderEmpty(message: string): void {
  revokePreview();
  appEl.innerHTML = `
    <main class="review-page">
      <header class="review-header">
        <div class="brand-mark">
          <img src="icons/icon32.png" alt="" />
          <span class="brand-name">${escapeHtml(t.appName)}</span>
        </div>
      </header>
      <div class="review-card">
        <p>${escapeHtml(message)}</p>
      </div>
    </main>
  `;
}

function render(): void {
  if (!record) {
    renderEmpty(feedback?.text || t.reviewNotFound);
    return;
  }

  const ext = extensionFromMimeType(record.mimeType);
  const title = record.reason === 'folder-permission' ? t.reviewPermissionTitle : t.reviewTitle;

  appEl.innerHTML = `
    <main class="review-page">
      <header class="review-header">
        <div class="brand-mark">
          <img src="icons/icon32.png" alt="" />
          <span class="brand-name">${escapeHtml(t.appName)}</span>
        </div>
      </header>

      <section class="review-card">
        <div>
          <h1>${escapeHtml(title)}</h1>
          ${
            record.reason === 'folder-permission'
              ? `<p style="margin-top: 6px; font-size: 13px; color: var(--ink-secondary);">${escapeHtml(t.reviewPermissionSubtitle)}</p>`
              : ''
          }
        </div>

        ${
          feedback
            ? `<div class="banner ${feedback.kind === 'ok' ? 'banner-ok' : 'banner-danger'}" role="status">${escapeHtml(feedback.text)}</div>`
            : ''
        }

        <video class="review-video" src="${previewUrl}" controls playsinline></video>

        <div class="meta-row tabular">
          <span>${escapeHtml(t.durationLabel)}: <strong><bdi class="ltr-inline">${escapeHtml(formatDuration(record.durationMs))}</bdi></strong></span>
          <span>${escapeHtml(t.sizeLabel)}: <strong><bdi class="ltr-inline">${escapeHtml(formatBytes(record.sizeBytes))}</bdi></strong></span>
        </div>

        <div class="field">
          <label class="field-label" for="review-filename">${escapeHtml(t.filenameLabel)}</label>
          <div class="input-wrap">
            <input id="review-filename" class="text-input" type="text" dir="ltr" value="${escapeHtml(draftName)}" />
            <span class="input-suffix">.${escapeHtml(ext)}</span>
          </div>
        </div>

        <div class="review-actions">
          <div class="save-buttons">
            ${
              dirHandle
                ? `<button type="button" class="btn btn-primary" id="btn-save-folder" ${busy ? 'disabled' : ''}>${ICONS.folder}<span>${escapeHtml(t.reviewSaveToFolder)}</span></button>`
                : ''
            }
            <button type="button" class="btn ${dirHandle ? 'btn-secondary' : 'btn-primary'}" id="btn-save-downloads" ${busy ? 'disabled' : ''}>
              ${ICONS.download}
              <span>${escapeHtml(t.reviewSaveToDownloads)}</span>
            </button>
            <button type="button" class="btn btn-secondary" id="btn-save-as" ${busy ? 'disabled' : ''}>
              <span>${escapeHtml(t.reviewSaveAs)}</span>
            </button>
          </div>

          <button type="button" class="btn btn-danger-soft" id="btn-delete" ${busy ? 'disabled' : ''}>
            ${ICONS.trash}
            <span>${escapeHtml(t.reviewDelete)}</span>
          </button>
        </div>
      </section>
    </main>
  `;

  appEl.querySelector<HTMLInputElement>('#review-filename')?.addEventListener('input', (e) => {
    draftName = (e.target as HTMLInputElement).value;
  });

  appEl.querySelector('#btn-save-folder')?.addEventListener('click', () => {
    void saveToCustomFolder();
  });

  appEl.querySelector('#btn-save-downloads')?.addEventListener('click', () => {
    void saveViaDownloads(false);
  });

  appEl.querySelector('#btn-save-as')?.addEventListener('click', () => {
    void saveViaDownloads(true);
  });

  appEl.querySelector('#btn-delete')?.addEventListener('click', () => {
    void discardPending();
  });
}

async function saveToCustomFolder(): Promise<void> {
  if (!record || !dirHandle) return;
  busy = true;
  feedback = null;
  render();

  try {
    const granted = await ensureDirectoryPermission(dirHandle, true);
    if (!granted) {
      feedback = { kind: 'danger', text: t.genericError };
      busy = false;
      render();
      return;
    }

    const saved = await writeBlobToDirectory(dirHandle, getCleanName(), record.blob);
    await deletePendingRecording(record.id);
    await sendRuntimeMessage({
      target: 'background',
      type: 'RECORD_EXTERNAL_SAVE',
      payload: {
        filename: saved.filename,
        savedPath: saved.savedPath,
        saveMode: 'custom-folder',
        durationMs: record.durationMs,
        sizeBytes: record.sizeBytes,
      },
    });
    record = null;
    feedback = { kind: 'ok', text: `${t.statusSaved}: ${saved.savedPath}` };
    render();
  } catch (err) {
    feedback = { kind: 'danger', text: err instanceof Error ? err.message : t.genericError };
    busy = false;
    render();
  }
}

async function saveViaDownloads(saveAs: boolean): Promise<void> {
  if (!record) return;
  busy = true;
  feedback = null;
  render();

  try {
    const cleanName = getCleanName();
    const relPath = saveAs
      ? cleanName
      : buildRelativeDownloadPath(settings.subfolderPath, cleanName);
    const url = URL.createObjectURL(record.blob);

    const downloadId = await chrome.downloads.download({
      url,
      filename: relPath,
      saveAs,
      conflictAction: 'uniquify',
    });

    await deletePendingRecording(record.id);
    await sendRuntimeMessage({
      target: 'background',
      type: 'RECORD_EXTERNAL_SAVE',
      payload: {
        filename: cleanName,
        savedPath: relPath,
        saveMode: saveAs ? 'save-as' : 'downloads-subfolder',
        durationMs: record.durationMs,
        sizeBytes: record.sizeBytes,
        downloadId,
      },
    });

    // Give Chrome time to initiate read before revoking the blob URL
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);

    record = null;
    feedback = { kind: 'ok', text: `${t.statusSaved}: ${cleanName}` };
    render();
  } catch (err) {
    feedback = { kind: 'danger', text: err instanceof Error ? err.message : t.genericError };
    busy = false;
    render();
  }
}

async function discardPending(): Promise<void> {
  if (!record) return;
  await deletePendingRecording(record.id);
  record = null;
  feedback = { kind: 'ok', text: t.reviewDeleted };
  render();
}

async function init(): Promise<void> {
  settings = await getSettings();
  t = getMessages(settings.locale);
  applyDocumentLocale(settings.locale);
  applyTheme(settings.theme);
  watchSystemTheme(() => settings.theme);
  document.title = `${t.reviewTitle} — ${t.appName}`;

  void pruneOldPendingRecordings();

  if (!pendingId) {
    renderEmpty(t.reviewNotFound);
    return;
  }

  const [found, handle] = await Promise.all([
    getPendingRecording(pendingId),
    getDirectoryHandle(),
  ]);

  dirHandle = handle;
  if (!found) {
    renderEmpty(t.reviewNotFound);
    return;
  }

  record = found;
  const ext = extensionFromMimeType(found.mimeType);
  draftName = found.filename.replace(new RegExp(`\\.${ext}$`, 'i'), '');
  previewUrl = URL.createObjectURL(found.blob);
  render();
}

window.addEventListener('beforeunload', revokePreview);
void init();
