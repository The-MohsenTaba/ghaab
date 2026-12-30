import '../styles';
import './options.css';

import { applyDocumentLocale, getMessages, type TranslationDict } from '../../shared/i18n';
import {
  clearDirectoryHandle,
  saveDirectoryHandle,
} from '../../shared/storage/idb-store';
import {
  getSettings,
  resetSettings,
  updateSettings,
} from '../../shared/storage/settings-store';
import type {
  CountdownSeconds,
  ExtensionSettings,
  FrameRateOption,
  LocaleCode,
  OutputFormat,
  QualityPreset,
  SaveMode,
  ThemeMode,
} from '../../shared/types/settings';
import {
  buildRelativeDownloadPath,
  renderFilenameTemplate,
  sanitizeSubfolderPath,
} from '../../shared/utils/filename';
import { applyTheme, watchSystemTheme } from '../../shared/utils/theme';
import { escapeHtml } from '../shared/dom';
import { ICONS } from '../shared/icons';

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
};

const appEl = document.getElementById('app') as HTMLElement;

let settings: ExtensionSettings;
let t: TranslationDict;
let statusTimer: number | null = null;
let folderError = '';

function showSavedStatus(label?: string): void {
  const el = document.getElementById('save-status');
  if (!el) return;
  el.textContent = label || t.saved;
  el.classList.add('is-visible');
  if (statusTimer !== null) window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => {
    el.classList.remove('is-visible');
  }, 1800);
}

async function applyPatch(patch: Partial<ExtensionSettings>, rerender = false): Promise<void> {
  settings = await updateSettings(patch);
  if (patch.locale) {
    t = getMessages(settings.locale);
    applyDocumentLocale(settings.locale);
    document.title = t.optionsTitle;
  }
  if (patch.theme) {
    applyTheme(settings.theme);
  }
  if (rerender) {
    render();
  }
  showSavedStatus();
}

function getPreviewFilename(): string {
  const base = renderFilenameTemplate(settings.filenameTemplate, {
    tabTitle: 'Meeting Notes',
  });
  return `${base}.${settings.outputFormat}`;
}

function getSubfolderPreview(): string {
  const rel = buildRelativeDownloadPath(settings.subfolderPath, getPreviewFilename());
  return `Downloads/${rel}`;
}

function updatePreviews(): void {
  const subPreview = document.getElementById('subfolder-preview');
  if (subPreview) subPreview.textContent = getSubfolderPreview();

  const filePreview = document.getElementById('template-preview');
  if (filePreview) filePreview.textContent = getPreviewFilename();
}

function render(): void {
  const pickerSupported = typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';

  appEl.innerHTML = `
    <div class="options-page">
      <header class="options-header">
        <div class="options-title-group">
          <img src="icons/icon48.png" alt="" />
          <div>
            <h1>${escapeHtml(t.optionsTitle)}</h1>
          </div>
        </div>
        <span class="save-status" id="save-status" role="status" aria-live="polite">${escapeHtml(t.saved)}</span>
      </header>

      <section class="settings-section" aria-labelledby="sec-storage">
        <h2 class="section-heading" id="sec-storage">${escapeHtml(t.sectionStorageTitle)}</h2>

        <div class="radio-group" role="radiogroup" aria-label="${escapeHtml(t.savePathLabel)}">
          <label class="radio-option ${settings.saveMode === 'downloads-subfolder' ? 'is-selected' : ''}">
            <input type="radio" name="saveMode" value="downloads-subfolder" ${settings.saveMode === 'downloads-subfolder' ? 'checked' : ''} />
            <div class="radio-content">
              <span class="radio-title">${escapeHtml(t.saveModeSubfolder)}</span>
              <span class="radio-desc">${escapeHtml(t.subfolderHelp)}</span>
              ${
                settings.saveMode === 'downloads-subfolder'
                  ? `
                <div class="input-wrap" style="max-width: 340px;">
                  <span class="input-suffix" style="border-inline-start: 0; border-inline-end: 1px solid var(--border);">Downloads/</span>
                  <input id="input-subfolder" class="text-input" type="text" dir="ltr" value="${escapeHtml(settings.subfolderPath)}" placeholder="Ghab" />
                </div>
                <span class="preview-line">${escapeHtml(t.previewLabel)}: <strong id="subfolder-preview" class="ltr-inline">${escapeHtml(getSubfolderPreview())}</strong></span>
              `
                  : ''
              }
            </div>
          </label>

          <label class="radio-option ${settings.saveMode === 'save-as' ? 'is-selected' : ''}">
            <input type="radio" name="saveMode" value="save-as" ${settings.saveMode === 'save-as' ? 'checked' : ''} />
            <div class="radio-content">
              <span class="radio-title">${escapeHtml(t.saveModeSaveAs)}</span>
              <span class="radio-desc">${escapeHtml(t.saveAsHelp)}</span>
            </div>
          </label>

          <label class="radio-option ${settings.saveMode === 'custom-folder' ? 'is-selected' : ''}">
            <input type="radio" name="saveMode" value="custom-folder" ${settings.saveMode === 'custom-folder' ? 'checked' : ''} />
            <div class="radio-content">
              <span class="radio-title">${escapeHtml(t.saveModeCustomFolder)}</span>
              <span class="radio-desc">${escapeHtml(pickerSupported ? t.customFolderHelp : t.folderApiUnsupported)}</span>
              ${
                settings.saveMode === 'custom-folder'
                  ? `
                <div class="folder-actions">
                  ${
                    settings.customFolderName
                      ? `<span class="folder-pill">${ICONS.folder}<bdi class="ltr-inline">${escapeHtml(settings.customFolderName)}</bdi></span>`
                      : `<span class="preview-line">${escapeHtml(t.customFolderNotSet)}</span>`
                  }
                  ${
                    pickerSupported
                      ? `<button type="button" class="btn btn-secondary" id="btn-pick-folder">${escapeHtml(settings.customFolderName ? t.changeFolder : t.pickFolder)}</button>`
                      : ''
                  }
                  ${
                    settings.customFolderName
                      ? `<button type="button" class="btn btn-ghost" id="btn-clear-folder">${escapeHtml(t.clearFolder)}</button>`
                      : ''
                  }
                </div>
                ${folderError ? `<span class="radio-desc" style="color: var(--danger);">${escapeHtml(folderError)}</span>` : ''}
              `
                  : ''
              }
            </div>
          </label>
        </div>

        <div class="field" style="margin-top: 4px;">
          <label class="field-label" for="input-template">${escapeHtml(t.filenameTemplateLabel)}</label>
          <div class="input-wrap">
            <input id="input-template" class="text-input" type="text" dir="ltr" value="${escapeHtml(settings.filenameTemplate)}" />
            <span class="input-suffix">.${escapeHtml(settings.outputFormat)}</span>
          </div>
          <div class="token-row">
            <span class="hint-text">${escapeHtml(t.filenameTemplateHelp)}</span>
            <button type="button" class="token-chip" data-token="{date}">${escapeHtml(t.tokenDate)} <bdi class="ltr-inline">{date}</bdi></button>
            <button type="button" class="token-chip" data-token="{time}">${escapeHtml(t.tokenTime)} <bdi class="ltr-inline">{time}</bdi></button>
            <button type="button" class="token-chip" data-token="{tab}">${escapeHtml(t.tokenTab)} <bdi class="ltr-inline">{tab}</bdi></button>
          </div>
          <span class="preview-line">${escapeHtml(t.previewLabel)}: <strong id="template-preview" class="ltr-inline">${escapeHtml(getPreviewFilename())}</strong></span>
        </div>

        <div class="setting-row" style="border-top: 1px solid var(--border); padding-top: 14px;">
          <div class="setting-label-group">
            <label class="setting-label" for="toggle-review">${escapeHtml(t.reviewBeforeSaveLabel)}</label>
            <span class="setting-help">${escapeHtml(t.reviewBeforeSaveHelp)}</span>
          </div>
          <label class="switch">
            <input id="toggle-review" type="checkbox" ${settings.reviewBeforeSave ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
      </section>

      <section class="settings-section" aria-labelledby="sec-av">
        <h2 class="section-heading" id="sec-av">${escapeHtml(t.sectionAudioVideoTitle)}</h2>

        <div class="setting-row">
          <div class="setting-label-group">
            <label class="setting-label" for="select-format">${escapeHtml(t.formatLabel)}</label>
            <span class="setting-help">${escapeHtml(t.formatHelp)}</span>
          </div>
          <select id="select-format" class="select-input">
            <option value="mp4" ${settings.outputFormat === 'mp4' ? 'selected' : ''}>${escapeHtml(t.formatMp4)}</option>
            <option value="webm" ${settings.outputFormat === 'webm' ? 'selected' : ''}>${escapeHtml(t.formatWebm)}</option>
          </select>
        </div>

        <div class="setting-row">
          <label class="setting-label" for="select-quality">${escapeHtml(t.qualityLabel)}</label>
          <select id="select-quality" class="select-input">
            <option value="compact" ${settings.quality === 'compact' ? 'selected' : ''}>${escapeHtml(t.qualityCompact)}</option>
            <option value="standard" ${settings.quality === 'standard' ? 'selected' : ''}>${escapeHtml(t.qualityStandard)}</option>
            <option value="high" ${settings.quality === 'high' ? 'selected' : ''}>${escapeHtml(t.qualityHigh)}</option>
          </select>
        </div>

        <div class="setting-row">
          <label class="setting-label" for="select-fps">${escapeHtml(t.frameRateLabel)}</label>
          <select id="select-fps" class="select-input">
            <option value="30" ${settings.frameRate === 30 ? 'selected' : ''}>${escapeHtml(t.fps30)}</option>
            <option value="60" ${settings.frameRate === 60 ? 'selected' : ''}>${escapeHtml(t.fps60)}</option>
          </select>
        </div>

        <div class="setting-row">
          <label class="setting-label" for="toggle-default-audio">${escapeHtml(t.defaultTabAudioLabel)}</label>
          <label class="switch">
            <input id="toggle-default-audio" type="checkbox" ${settings.includeTabAudio ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>

        <div class="setting-row">
          <label class="setting-label" for="toggle-default-mic">${escapeHtml(t.defaultMicLabel)}</label>
          <label class="switch">
            <input id="toggle-default-mic" type="checkbox" ${settings.includeMic ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>

        <div class="setting-row">
          <label class="setting-label" for="toggle-start-muted">${escapeHtml(t.startMutedLabel)}</label>
          <label class="switch">
            <input id="toggle-start-muted" type="checkbox" ${settings.startMuted ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>

        <div class="setting-row">
          <div class="setting-label-group">
            <label class="setting-label" for="toggle-monitor">${escapeHtml(t.monitorTabAudioLabel)}</label>
            <span class="setting-help">${escapeHtml(t.monitorTabAudioHelp)}</span>
          </div>
          <label class="switch">
            <input id="toggle-monitor" type="checkbox" ${settings.monitorTabAudio ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
      </section>

      <section class="settings-section" aria-labelledby="sec-appearance">
        <h2 class="section-heading" id="sec-appearance">${escapeHtml(t.sectionAppearanceTitle)}</h2>

        <div class="setting-row">
          <label class="setting-label" for="select-locale">${escapeHtml(t.languageLabel)}</label>
          <select id="select-locale" class="select-input">
            <option value="fa" ${settings.locale === 'fa' ? 'selected' : ''}>فارسی</option>
            <option value="en" ${settings.locale === 'en' ? 'selected' : ''}>English</option>
          </select>
        </div>

        <div class="setting-row">
          <label class="setting-label" for="select-theme">${escapeHtml(t.themeLabel)}</label>
          <select id="select-theme" class="select-input">
            <option value="system" ${settings.theme === 'system' ? 'selected' : ''}>${escapeHtml(t.themeSystem)}</option>
            <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>${escapeHtml(t.themeLight)}</option>
            <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>${escapeHtml(t.themeDark)}</option>
          </select>
        </div>

        <div class="setting-row">
          <label class="setting-label" for="select-countdown">${escapeHtml(t.countdownLabel)}</label>
          <select id="select-countdown" class="select-input">
            <option value="0" ${settings.countdownSeconds === 0 ? 'selected' : ''}>${escapeHtml(t.countdownOff)}</option>
            <option value="3" ${settings.countdownSeconds === 3 ? 'selected' : ''}>${escapeHtml(t.countdown3s)}</option>
          </select>
        </div>

        <div class="setting-row" style="align-items: flex-start;">
          <div class="setting-label-group" style="flex: 1;">
            <span class="setting-label">${escapeHtml(t.shortcutsLabel)}</span>
            <div class="shortcut-list" style="margin-top: 8px;">
              <div class="shortcut-item">
                <span>${escapeHtml(t.shortcutToggleRecording)}</span>
                <kbd>Alt + Shift + R</kbd>
              </div>
              <div class="shortcut-item">
                <span>${escapeHtml(t.shortcutToggleMute)}</span>
                <kbd>Alt + Shift + M</kbd>
              </div>
            </div>
            <span class="setting-help" style="margin-top: 6px;">${escapeHtml(t.shortcutHint)}</span>
          </div>
        </div>
      </section>

      <footer class="options-footer">
        <button type="button" class="btn btn-secondary" id="btn-reset">${escapeHtml(t.resetDefaults)}</button>
      </footer>
    </div>
  `;

  bindEvents();
}

function bindEvents(): void {
  appEl.querySelectorAll<HTMLInputElement>('input[name="saveMode"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      folderError = '';
      void applyPatch({ saveMode: radio.value as SaveMode }, true);
    });
  });

  appEl.querySelector<HTMLInputElement>('#input-subfolder')?.addEventListener('input', (e) => {
    const cleaned = sanitizeSubfolderPath((e.target as HTMLInputElement).value);
    settings = { ...settings, subfolderPath: cleaned };
    updatePreviews();
    void updateSettings({ subfolderPath: cleaned }).then(() => showSavedStatus());
  });

  appEl.querySelector<HTMLInputElement>('#input-template')?.addEventListener('input', (e) => {
    const val = (e.target as HTMLInputElement).value;
    settings = { ...settings, filenameTemplate: val };
    updatePreviews();
    void updateSettings({ filenameTemplate: val }).then(() => showSavedStatus());
  });

  appEl.querySelectorAll<HTMLButtonElement>('[data-token]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const token = chip.dataset.token || '';
      const input = appEl.querySelector<HTMLInputElement>('#input-template');
      if (!input) return;
      const next = input.value.trim() ? `${input.value.trim()}-${token}` : token;
      input.value = next;
      settings = { ...settings, filenameTemplate: next };
      updatePreviews();
      void updateSettings({ filenameTemplate: next }).then(() => showSavedStatus());
    });
  });

  appEl.querySelector('#btn-pick-folder')?.addEventListener('click', async () => {
    folderError = '';
    const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
    if (!picker) return;
    try {
      const handle = await picker({ mode: 'readwrite' });
      await saveDirectoryHandle(handle);
      await applyPatch({ customFolderName: handle.name, saveMode: 'custom-folder' }, true);
    } catch (err) {
      if ((err as DOMException)?.name !== 'AbortError') {
        folderError = t.genericError;
        render();
      }
    }
  });

  appEl.querySelector('#btn-clear-folder')?.addEventListener('click', async () => {
    await clearDirectoryHandle();
    await applyPatch({ customFolderName: '' }, true);
  });

  appEl.querySelector<HTMLInputElement>('#toggle-review')?.addEventListener('change', (e) => {
    void applyPatch({ reviewBeforeSave: (e.target as HTMLInputElement).checked });
  });

  appEl.querySelector<HTMLSelectElement>('#select-format')?.addEventListener('change', (e) => {
    void applyPatch({ outputFormat: (e.target as HTMLSelectElement).value as OutputFormat }, true);
  });

  appEl.querySelector<HTMLSelectElement>('#select-quality')?.addEventListener('change', (e) => {
    void applyPatch({ quality: (e.target as HTMLSelectElement).value as QualityPreset });
  });

  appEl.querySelector<HTMLSelectElement>('#select-fps')?.addEventListener('change', (e) => {
    void applyPatch({ frameRate: Number((e.target as HTMLSelectElement).value) as FrameRateOption });
  });

  appEl.querySelector<HTMLInputElement>('#toggle-default-audio')?.addEventListener('change', (e) => {
    void applyPatch({ includeTabAudio: (e.target as HTMLInputElement).checked });
  });

  appEl.querySelector<HTMLInputElement>('#toggle-default-mic')?.addEventListener('change', (e) => {
    void applyPatch({ includeMic: (e.target as HTMLInputElement).checked });
  });

  appEl.querySelector<HTMLInputElement>('#toggle-start-muted')?.addEventListener('change', (e) => {
    void applyPatch({ startMuted: (e.target as HTMLInputElement).checked });
  });

  appEl.querySelector<HTMLInputElement>('#toggle-monitor')?.addEventListener('change', (e) => {
    void applyPatch({ monitorTabAudio: (e.target as HTMLInputElement).checked });
  });

  appEl.querySelector<HTMLSelectElement>('#select-locale')?.addEventListener('change', (e) => {
    void applyPatch({ locale: (e.target as HTMLSelectElement).value as LocaleCode }, true);
  });

  appEl.querySelector<HTMLSelectElement>('#select-theme')?.addEventListener('change', (e) => {
    void applyPatch({ theme: (e.target as HTMLSelectElement).value as ThemeMode });
  });

  appEl.querySelector<HTMLSelectElement>('#select-countdown')?.addEventListener('change', (e) => {
    void applyPatch({
      countdownSeconds: Number((e.target as HTMLSelectElement).value) as CountdownSeconds,
    });
  });

  appEl.querySelector('#btn-reset')?.addEventListener('click', async () => {
    await clearDirectoryHandle();
    settings = await resetSettings();
    t = getMessages(settings.locale);
    applyDocumentLocale(settings.locale);
    applyTheme(settings.theme);
    render();
    showSavedStatus(t.resetDone);
  });
}

async function init(): Promise<void> {
  settings = await getSettings();
  t = getMessages(settings.locale);
  applyDocumentLocale(settings.locale);
  applyTheme(settings.theme);
  watchSystemTheme(() => settings.theme);
  document.title = t.optionsTitle;
  render();
}

void init();
