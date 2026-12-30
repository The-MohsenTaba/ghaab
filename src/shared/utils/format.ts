function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

/**
 * Formats milliseconds into MM:SS or HH:MM:SS using Western digits for consistent
 * alignment inside <bdi dir="ltr"> and tabular-nums containers.
 */
export function formatDuration(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

/**
 * Compact duration suitable for the 4-character Chrome action badge.
 */
export function formatBadgeDuration(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  if (totalSeconds < 60) {
    return `0:${pad2(totalSeconds)}`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 10) {
    return `${minutes}:${pad2(totalSeconds % 60)}`;
  }
  if (minutes < 100) {
    return `${minutes}m`;
  }
  return `${Math.floor(minutes / 60)}h`;
}

/**
 * Formats byte counts cleanly as B, KB, MB, or GB.
 */
export function formatBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}
