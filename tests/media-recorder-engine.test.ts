import { describe, expect, it } from 'vitest';
import { ElapsedTimer, pickSupportedMimeType } from '../src/core/media-recorder-engine';

describe('pickSupportedMimeType', () => {
  it('picks the first supported candidate in priority order', () => {
    const result = pickSupportedMimeType(
      ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'],
      (mime) => mime === 'video/webm;codecs=vp8,opus' || mime === 'video/webm',
    );
    expect(result).toBe('video/webm;codecs=vp8,opus');
  });

  it('falls back to video/webm when no candidate is supported', () => {
    expect(pickSupportedMimeType(['video/webm;codecs=av1'], () => false)).toBe('video/webm');
  });
});

describe('ElapsedTimer', () => {
  it('excludes paused duration accurately', () => {
    let now = 1_000;
    const timer = new ElapsedTimer(() => now);

    timer.start();
    now = 4_000;
    expect(timer.getElapsedMs()).toBe(3_000);

    timer.pause();
    now = 14_000; // 10s paused
    expect(timer.getElapsedMs()).toBe(3_000);

    timer.resume();
    now = 19_000; // 5s active
    expect(timer.getElapsedMs()).toBe(8_000);

    expect(timer.stop()).toBe(8_000);
    now = 50_000;
    expect(timer.getElapsedMs()).toBe(8_000);
  });
});
