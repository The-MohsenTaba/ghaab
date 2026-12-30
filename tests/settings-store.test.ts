import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SETTINGS_SCHEMA_VERSION } from '../src/shared/constants/defaults';
import { normalizeSettings } from '../src/shared/storage/settings-store';

describe('normalizeSettings', () => {
  it('returns defaults when given null or empty object', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it('sanitizes invalid enum values and traversal paths', () => {
    const result = normalizeSettings({
      schemaVersion: 99,
      defaultSource: 'invalid',
      saveMode: 'ftp',
      subfolderPath: '../../Clips\\2026',
      quality: 'ultra-8k',
      outputFormat: 'avi',
      frameRate: 144,
      theme: 'neon',
      locale: 'fr',
      countdownSeconds: 10,
      filenameTemplate: '   ',
      includeMic: 'yes',
    });

    expect(result.schemaVersion).toBe(SETTINGS_SCHEMA_VERSION);
    expect(result.defaultSource).toBe(DEFAULT_SETTINGS.defaultSource);
    expect(result.saveMode).toBe(DEFAULT_SETTINGS.saveMode);
    expect(result.subfolderPath).toBe('Clips/2026');
    expect(result.quality).toBe(DEFAULT_SETTINGS.quality);
    expect(result.outputFormat).toBe('mp4');
    expect(result.frameRate).toBe(DEFAULT_SETTINGS.frameRate);
    expect(result.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(result.locale).toBe(DEFAULT_SETTINGS.locale);
    expect(result.countdownSeconds).toBe(DEFAULT_SETTINGS.countdownSeconds);
    expect(result.filenameTemplate).toBe(DEFAULT_SETTINGS.filenameTemplate);
    expect(result.includeMic).toBe(DEFAULT_SETTINGS.includeMic);
  });

  it('preserves valid custom overrides', () => {
    const result = normalizeSettings({
      saveMode: 'custom-folder',
      customFolderName: 'Videos',
      quality: 'high',
      outputFormat: 'webm',
      frameRate: 60,
      locale: 'en',
      theme: 'dark',
      countdownSeconds: 3,
      reviewBeforeSave: true,
    });

    expect(result.saveMode).toBe('custom-folder');
    expect(result.customFolderName).toBe('Videos');
    expect(result.quality).toBe('high');
    expect(result.outputFormat).toBe('webm');
    expect(result.frameRate).toBe(60);
    expect(result.locale).toBe('en');
    expect(result.theme).toBe('dark');
    expect(result.countdownSeconds).toBe(3);
    expect(result.reviewBeforeSave).toBe(true);
  });
});
