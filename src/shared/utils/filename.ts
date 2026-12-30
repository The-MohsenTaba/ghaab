const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]+/g;
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function stripExtension(name: string, ext: string): string {
  const suffix = `.${ext.toLowerCase()}`;
  if (name.toLowerCase().endsWith(suffix)) {
    return name.slice(0, -suffix.length);
  }
  return name;
}

/**
 * Cleans a user-provided filename while keeping Persian/Unicode letters intact.
 * Never allows path separators or illegal filesystem characters.
 */
export function sanitizeFilename(raw: string, fallback = 'ghab-recording', ext = 'webm'): string {
  const cleanExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webm';
  const baseInput = stripExtension(raw.trim(), cleanExt);

  let cleaned = baseInput
    .replace(ILLEGAL_FILENAME_CHARS, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.\-\s]+|[.\-\s]+$/g, '');

  if (!cleaned || WINDOWS_RESERVED_NAMES.test(cleaned)) {
    cleaned = stripExtension(fallback.trim(), cleanExt)
      .replace(ILLEGAL_FILENAME_CHARS, '-')
      .replace(/^[.\-\s]+|[.\-\s]+$/g, '') || 'ghab-recording';
  }

  const maxBaseLength = Math.max(12, 120 - cleanExt.length - 1);
  if (cleaned.length > maxBaseLength) {
    cleaned = cleaned.slice(0, maxBaseLength).replace(/[.\-\s]+$/g, '');
  }

  return `${cleaned}.${cleanExt}`;
}

/**
 * Normalizes a relative subfolder path inside Chrome's Downloads directory.
 * Strips path traversal segments (., ..), leading/trailing slashes, and invalid chars.
 */
export function sanitizeSubfolderPath(raw: string): string {
  const normalized = raw.replace(/\\/g, '/').trim();
  if (!normalized) return '';

  const segments = normalized
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment !== '' && segment !== '.' && segment !== '..')
    .map((segment) =>
      segment
        .replace(ILLEGAL_FILENAME_CHARS, '-')
        .replace(/\s+/g, ' ')
        .replace(/^[.\-\s]+|[.\-\s]+$/g, '')
        .slice(0, 48),
    )
    .filter((segment) => segment.length > 0 && !WINDOWS_RESERVED_NAMES.test(segment));

  return segments.join('/');
}

function detectKnownExtension(name: string): string | null {
  const match = name.trim().match(/\.(mp4|webm|ogv)$/i);
  return match ? match[1].toLowerCase() : null;
}

function stripKnownExtension(name: string): string {
  return name.trim().replace(/\.(mp4|webm|ogv)$/i, '');
}

/**
 * Combines a sanitized subfolder path and filename into a Chrome downloads relative path.
 * Preserves an explicit .mp4/.webm/.ogv extension when present.
 */
export function buildRelativeDownloadPath(subfolder: string, filename: string): string {
  const cleanFolder = sanitizeSubfolderPath(subfolder);
  const ext = detectKnownExtension(filename) ?? 'webm';
  const cleanFile = sanitizeFilename(filename, 'ghab-recording', ext);
  return cleanFolder ? `${cleanFolder}/${cleanFile}` : cleanFile;
}

export interface TemplateContext {
  date?: Date;
  tabTitle?: string;
}

function cleanTabSlug(title?: string): string {
  if (!title) return 'tab';
  const cleaned = title
    .replace(ILLEGAL_FILENAME_CHARS, ' ')
    .replace(/[^\p{L}\p{N}\s_-]+/gu, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 40)
    .replace(/^[.\-_]+|[.\-_]+$/g, '');
  return cleaned || 'tab';
}

/**
 * Expands {date}, {time}, and {tab} placeholders in a filename template.
 * Returns the base name without extension.
 */
export function renderFilenameTemplate(template: string, context: TemplateContext = {}): string {
  const now = context.date ?? new Date();
  const datePart = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const timePart = `${pad2(now.getHours())}-${pad2(now.getMinutes())}-${pad2(now.getSeconds())}`;
  const tabPart = cleanTabSlug(context.tabTitle);

  const source = stripKnownExtension(template.trim()) || 'ghab-{date}-{time}';
  const rendered = source
    .replace(/\{date\}/gi, datePart)
    .replace(/\{time\}/gi, timePart)
    .replace(/\{tab\}/gi, tabPart);

  return stripExtension(sanitizeFilename(rendered, `ghab-${datePart}-${timePart}`, 'webm'), 'webm');
}

/**
 * Returns true for browser-internal or protected URLs where tabCapture cannot run.
 */
export function isRestrictedTabUrl(url?: string): boolean {
  if (!url) return true;
  const lower = url.toLowerCase();
  const restrictedPrefixes = [
    'chrome://',
    'chrome-extension://',
    'edge://',
    'brave://',
    'opera://',
    'vivaldi://',
    'about:',
    'devtools://',
    'view-source:',
    'https://chromewebstore.google.com',
    'https://chrome.google.com/webstore',
  ];
  return restrictedPrefixes.some((prefix) => lower.startsWith(prefix));
}

export function extensionFromMimeType(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4')) return 'mp4';
  if (lower.includes('ogg')) return 'ogv';
  return 'webm';
}
