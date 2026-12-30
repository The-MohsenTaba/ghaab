import { DEFAULT_SETTINGS, SETTINGS_SCHEMA_VERSION, STORAGE_KEYS } from '../constants/defaults';
import type {
  CaptureSource,
  CountdownSeconds,
  ExtensionSettings,
  FrameRateOption,
  LocaleCode,
  OutputFormat,
  QualityPreset,
  SaveMode,
  ThemeMode,
} from '../types/settings';
import { sanitizeSubfolderPath } from '../utils/filename';

const VALID_SOURCES = new Set<CaptureSource>(['tab', 'screen']);
const VALID_SAVE_MODES = new Set<SaveMode>(['downloads-subfolder', 'save-as', 'custom-folder']);
const VALID_QUALITIES = new Set<QualityPreset>(['compact', 'standard', 'high']);
const VALID_OUTPUT_FORMATS = new Set<OutputFormat>(['mp4', 'webm']);
const VALID_FPS = new Set<FrameRateOption>([30, 60]);
const VALID_THEMES = new Set<ThemeMode>(['system', 'light', 'dark']);
const VALID_LOCALES = new Set<LocaleCode>(['fa', 'en']);
const VALID_COUNTDOWNS = new Set<CountdownSeconds>([0, 3]);

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asString(value: unknown, fallback: string, maxLen = 120): string {
  return typeof value === 'string' ? value.slice(0, maxLen) : fallback;
}

/**
 * Validates and migrates raw stored settings into a complete ExtensionSettings object.
 * Guarantees safe defaults even when fields are missing, renamed, or corrupted.
 */
export function normalizeSettings(raw: unknown): ExtensionSettings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<ExtensionSettings>;

  const defaultSource = VALID_SOURCES.has(input.defaultSource as CaptureSource)
    ? (input.defaultSource as CaptureSource)
    : DEFAULT_SETTINGS.defaultSource;

  const saveMode = VALID_SAVE_MODES.has(input.saveMode as SaveMode)
    ? (input.saveMode as SaveMode)
    : DEFAULT_SETTINGS.saveMode;

  const quality = VALID_QUALITIES.has(input.quality as QualityPreset)
    ? (input.quality as QualityPreset)
    : DEFAULT_SETTINGS.quality;

  const outputFormat = VALID_OUTPUT_FORMATS.has(input.outputFormat as OutputFormat)
    ? (input.outputFormat as OutputFormat)
    : DEFAULT_SETTINGS.outputFormat;

  const frameRate = VALID_FPS.has(input.frameRate as FrameRateOption)
    ? (input.frameRate as FrameRateOption)
    : DEFAULT_SETTINGS.frameRate;

  const theme = VALID_THEMES.has(input.theme as ThemeMode)
    ? (input.theme as ThemeMode)
    : DEFAULT_SETTINGS.theme;

  const locale = VALID_LOCALES.has(input.locale as LocaleCode)
    ? (input.locale as LocaleCode)
    : DEFAULT_SETTINGS.locale;

  const countdownSeconds = VALID_COUNTDOWNS.has(input.countdownSeconds as CountdownSeconds)
    ? (input.countdownSeconds as CountdownSeconds)
    : DEFAULT_SETTINGS.countdownSeconds;

  const rawFolder = asString(input.subfolderPath, DEFAULT_SETTINGS.subfolderPath, 100);
  const subfolderPath = sanitizeSubfolderPath(rawFolder);

  const filenameTemplate =
    asString(input.filenameTemplate, DEFAULT_SETTINGS.filenameTemplate, 80).trim() ||
    DEFAULT_SETTINGS.filenameTemplate;

  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    defaultSource,
    saveMode,
    subfolderPath,
    customFolderName: asString(input.customFolderName, '', 80).trim(),
    filenameTemplate,
    reviewBeforeSave: asBoolean(input.reviewBeforeSave, DEFAULT_SETTINGS.reviewBeforeSave),
    includeTabAudio: asBoolean(input.includeTabAudio, DEFAULT_SETTINGS.includeTabAudio),
    includeMic: asBoolean(input.includeMic, DEFAULT_SETTINGS.includeMic),
    startMuted: asBoolean(input.startMuted, DEFAULT_SETTINGS.startMuted),
    monitorTabAudio: asBoolean(input.monitorTabAudio, DEFAULT_SETTINGS.monitorTabAudio),
    quality,
    outputFormat,
    frameRate,
    countdownSeconds,
    theme,
    locale,
  };
}

export async function getSettings(): Promise<ExtensionSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.settings);
  return normalizeSettings(result[STORAGE_KEYS.settings]);
}

export async function updateSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next = normalizeSettings({ ...current, ...patch, schemaVersion: SETTINGS_SCHEMA_VERSION });
  await chrome.storage.local.set({ [STORAGE_KEYS.settings]: next });
  return next;
}

export async function resetSettings(): Promise<ExtensionSettings> {
  const next = normalizeSettings(DEFAULT_SETTINGS);
  await chrome.storage.local.set({ [STORAGE_KEYS.settings]: next });
  return next;
}

export function onSettingsChanged(listener: (settings: ExtensionSettings) => void): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local') return;
    if (!changes[STORAGE_KEYS.settings]) return;
    listener(normalizeSettings(changes[STORAGE_KEYS.settings].newValue));
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}
