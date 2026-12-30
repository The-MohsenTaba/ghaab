import {
  getMimeCandidatesForFormat,
  PREFERRED_MIME_TYPES,
  QUALITY_PRESETS,
} from '../shared/constants/defaults';
import type { OutputFormat, QualityPreset } from '../shared/types/settings';

/**
 * Selects the highest-priority supported MIME type from candidates.
 * Extracted as a pure function for straightforward unit testing.
 */
export function pickSupportedMimeType(
  candidates: readonly string[] = PREFERRED_MIME_TYPES,
  isSupported: (mime: string) => boolean = (mime) =>
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.isTypeSupported === 'function' &&
    MediaRecorder.isTypeSupported(mime),
): string {
  for (const mime of candidates) {
    if (isSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

/**
 * Pause-aware elapsed duration tracker (in milliseconds).
 */
export class ElapsedTimer {
  private accumulatedMs = 0;
  private segmentStartMs: number | null = null;
  private readonly now: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.now = nowFn;
  }

  start(): void {
    this.accumulatedMs = 0;
    this.segmentStartMs = this.now();
  }

  pause(): void {
    if (this.segmentStartMs === null) return;
    this.accumulatedMs += Math.max(0, this.now() - this.segmentStartMs);
    this.segmentStartMs = null;
  }

  resume(): void {
    if (this.segmentStartMs !== null) return;
    this.segmentStartMs = this.now();
  }

  stop(): number {
    this.pause();
    return this.accumulatedMs;
  }

  getElapsedMs(): number {
    if (this.segmentStartMs === null) {
      return this.accumulatedMs;
    }
    return this.accumulatedMs + Math.max(0, this.now() - this.segmentStartMs);
  }
}

export interface RecordingResult {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  sizeBytes: number;
}

export interface MediaRecorderEngineOptions {
  videoTrack: MediaStreamTrack;
  audioTrack: MediaStreamTrack | null;
  quality: QualityPreset;
  outputFormat?: OutputFormat;
  onTick?: (elapsedMs: number) => void;
  onTrackEnded?: () => void;
}

/**
 * Encodes a composed video + optional audio MediaStream into a WebM Blob.
 * Safely handles pause/resume, track-ended stops (e.g. Chrome's Stop Sharing bar),
 * and full cleanup on discard/stop.
 */
export class MediaRecorderEngine {
  private readonly composedStream: MediaStream;
  private readonly recorder: MediaRecorder;
  private readonly timer = new ElapsedTimer();
  private readonly mimeType: string;
  private readonly videoTrack: MediaStreamTrack;
  private readonly onTick?: (elapsedMs: number) => void;
  private readonly onTrackEnded?: () => void;
  private readonly handleTrackEnded: () => void;

  private chunks: Blob[] = [];
  private tickIntervalId: number | null = null;
  private stopPromise: Promise<RecordingResult> | null = null;
  private discarded = false;
  private startedAt = 0;

  constructor(options: MediaRecorderEngineOptions) {
    this.videoTrack = options.videoTrack;
    this.onTick = options.onTick;
    this.onTrackEnded = options.onTrackEnded;

    const tracks: MediaStreamTrack[] = [options.videoTrack];
    if (options.audioTrack) {
      tracks.push(options.audioTrack);
    }
    this.composedStream = new MediaStream(tracks);

    const candidates = getMimeCandidatesForFormat(options.outputFormat ?? 'mp4');
    this.mimeType = pickSupportedMimeType(candidates);
    const preset = QUALITY_PRESETS[options.quality];

    const recorderOptions: MediaRecorderOptions = {
      mimeType: this.mimeType,
      videoBitsPerSecond: preset.videoBitsPerSecond,
    };
    if (options.audioTrack) {
      recorderOptions.audioBitsPerSecond = preset.audioBitsPerSecond;
    }

    try {
      this.recorder = new MediaRecorder(this.composedStream, recorderOptions);
    } catch {
      this.recorder = new MediaRecorder(this.composedStream);
    }

    this.recorder.ondataavailable = (event: BlobEvent) => {
      if (!this.discarded && event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    this.handleTrackEnded = () => {
      if (!this.discarded && this.recorder.state !== 'inactive') {
        this.onTrackEnded?.();
      }
    };
    this.videoTrack.addEventListener('ended', this.handleTrackEnded);
  }

  get state(): RecordingState {
    return this.recorder.state;
  }

  get startTimestamp(): number {
    return this.startedAt;
  }

  getElapsedMs(): number {
    return this.timer.getElapsedMs();
  }

  start(): void {
    this.chunks = [];
    this.discarded = false;
    this.startedAt = Date.now();
    this.timer.start();
    this.recorder.start(1000);
    this.startTicker();
  }

  pause(): void {
    if (this.recorder.state !== 'recording') return;
    this.recorder.pause();
    this.timer.pause();
    this.stopTicker();
  }

  resume(): void {
    if (this.recorder.state !== 'paused') return;
    this.recorder.resume();
    this.timer.resume();
    this.startTicker();
  }

  stop(): Promise<RecordingResult> {
    if (this.stopPromise) return this.stopPromise;

    this.stopTicker();
    this.videoTrack.removeEventListener('ended', this.handleTrackEnded);

    const durationMs = this.timer.stop();

    if (this.recorder.state === 'inactive') {
      const resolvedMime = this.recorder.mimeType || this.mimeType;
      const blob = new Blob(this.chunks, { type: resolvedMime });
      this.stopPromise = Promise.resolve({
        blob,
        mimeType: resolvedMime,
        durationMs,
        sizeBytes: blob.size,
      });
      return this.stopPromise;
    }

    this.stopPromise = new Promise<RecordingResult>((resolve, reject) => {
      this.recorder.onstop = () => {
        const resolvedMime = this.recorder.mimeType || this.mimeType;
        const blob = new Blob(this.chunks, { type: resolvedMime });
        resolve({
          blob,
          mimeType: resolvedMime,
          durationMs,
          sizeBytes: blob.size,
        });
      };

      this.recorder.onerror = (event) => {
        reject(new Error(`MediaRecorder error: ${event.type}`));
      };

      try {
        if (this.recorder.state === 'paused') {
          this.recorder.resume();
        }
        this.recorder.requestData();
        this.recorder.stop();
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });

    return this.stopPromise;
  }

  discard(): void {
    this.discarded = true;
    this.stopTicker();
    this.videoTrack.removeEventListener('ended', this.handleTrackEnded);
    this.timer.stop();
    if (this.recorder.state !== 'inactive') {
      try {
        this.recorder.onstop = null;
        this.recorder.stop();
      } catch {
        // ignore stop errors while discarding
      }
    }
    this.chunks = [];
  }

  private startTicker(): void {
    this.stopTicker();
    if (!this.onTick) return;
    this.tickIntervalId = window.setInterval(() => {
      this.onTick?.(this.timer.getElapsedMs());
    }, 1000);
  }

  private stopTicker(): void {
    if (this.tickIntervalId !== null) {
      window.clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }
  }
}
