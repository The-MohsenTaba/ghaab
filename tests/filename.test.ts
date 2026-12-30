import { describe, expect, it } from 'vitest';
import {
  buildRelativeDownloadPath,
  extensionFromMimeType,
  isRestrictedTabUrl,
  renderFilenameTemplate,
  sanitizeFilename,
  sanitizeSubfolderPath,
} from '../src/shared/utils/filename';

describe('sanitizeFilename', () => {
  it('preserves Persian and Latin letters with webm extension', () => {
    expect(sanitizeFilename('جلسه هفتگی تیم')).toBe('جلسه-هفتگی-تیم.webm');
    expect(sanitizeFilename('Demo Video 01.webm')).toBe('Demo-Video-01.webm');
  });

  it('strips illegal filesystem characters and prevents path separators', () => {
    expect(sanitizeFilename('foo/bar\\baz:test*?"<>|')).toBe('foo-bar-baz-test.webm');
    expect(sanitizeFilename('../../etc/passwd')).toBe('etc-passwd.webm');
  });

  it('falls back safely when empty or reserved Windows name', () => {
    expect(sanitizeFilename('   ', 'my-fallback')).toBe('my-fallback.webm');
    expect(sanitizeFilename('CON', 'my-fallback')).toBe('my-fallback.webm');
    expect(sanitizeFilename('nul.webm', 'my-fallback')).toBe('my-fallback.webm');
  });

  it('caps excessively long filenames while keeping extension', () => {
    const longName = 'a'.repeat(200);
    const result = sanitizeFilename(longName);
    expect(result.endsWith('.webm')).toBe(true);
    expect(result.length).toBeLessThanOrEqual(120);
  });
});

describe('sanitizeSubfolderPath', () => {
  it('removes traversal segments and normalizes slashes', () => {
    expect(sanitizeSubfolderPath('\\Ghab\\..\\Recordings/2026/')).toBe('Ghab/Recordings/2026');
    expect(sanitizeSubfolderPath('../../../outside')).toBe('outside');
    expect(sanitizeSubfolderPath('   ')).toBe('');
  });
});

describe('buildRelativeDownloadPath', () => {
  it('combines sanitized subfolder and filename without leading slash', () => {
    expect(buildRelativeDownloadPath('Ghab/Clips', 'جلسه.webm')).toBe('Ghab/Clips/جلسه.webm');
    expect(buildRelativeDownloadPath('Ghab/Clips', 'جلسه.mp4')).toBe('Ghab/Clips/جلسه.mp4');
    expect(buildRelativeDownloadPath('', 'demo')).toBe('demo.webm');
  });
});

describe('renderFilenameTemplate', () => {
  it('replaces date, time, and tab placeholders', () => {
    const date = new Date(2026, 11, 30, 14, 5, 9);
    expect(
      renderFilenameTemplate('clip-{date}-{time}-{tab}', {
        date,
        tabTitle: 'گزارش هفتگی / Team Sync!',
      }),
    ).toBe('clip-2026-12-30-14-05-09-گزارش-هفتگی-Team-Sync');
  });

  it('uses default template when blank', () => {
    const date = new Date(2026, 0, 2, 3, 4, 5);
    expect(renderFilenameTemplate('', { date })).toBe('ghab-2026-01-02-03-04-05');
  });
});

describe('isRestrictedTabUrl', () => {
  it('flags browser-internal and webstore URLs', () => {
    expect(isRestrictedTabUrl('chrome://extensions')).toBe(true);
    expect(isRestrictedTabUrl('chrome-extension://abc/popup.html')).toBe(true);
    expect(isRestrictedTabUrl('about:blank')).toBe(true);
    expect(isRestrictedTabUrl('https://chromewebstore.google.com/detail/xyz')).toBe(true);
    expect(isRestrictedTabUrl(undefined)).toBe(true);
  });

  it('allows normal web pages', () => {
    expect(isRestrictedTabUrl('https://example.com')).toBe(false);
    expect(isRestrictedTabUrl('http://localhost:5173/app')).toBe(false);
  });
});

describe('extensionFromMimeType', () => {
  it('maps supported mime types to file extensions', () => {
    expect(extensionFromMimeType('video/webm;codecs=vp9,opus')).toBe('webm');
    expect(extensionFromMimeType('video/mp4')).toBe('mp4');
    expect(extensionFromMimeType('video/ogg')).toBe('ogv');
  });
});
