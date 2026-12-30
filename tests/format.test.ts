import { describe, expect, it } from 'vitest';
import { formatBadgeDuration, formatBytes, formatDuration } from '../src/shared/utils/format';

describe('formatDuration', () => {
  it('formats seconds, minutes, and hours cleanly', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(-5000)).toBe('00:00');
    expect(formatDuration(9_000)).toBe('00:09');
    expect(formatDuration(65_000)).toBe('01:05');
    expect(formatDuration(3_725_000)).toBe('01:02:05');
  });
});

describe('formatBadgeDuration', () => {
  it('keeps output compact for the Chrome badge', () => {
    expect(formatBadgeDuration(5_000)).toBe('0:05');
    expect(formatBadgeDuration(125_000)).toBe('2:05');
    expect(formatBadgeDuration(15 * 60_000)).toBe('15m');
    expect(formatBadgeDuration(125 * 60_000)).toBe('2h');
  });
});

describe('formatBytes', () => {
  it('formats B, KB, MB, and GB accurately', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(250 * 1024)).toBe('250 KB');
    expect(formatBytes(12.4 * 1024 * 1024)).toBe('12.4 MB');
    expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB');
  });
});
