import {
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  WEBM,
  WebMOutputFormat,
} from 'mediabunny';
import type { OutputFormat } from '../shared/types/settings';

export interface RemuxResult {
  blob: Blob;
  mimeType: string;
  remuxed: boolean;
}

async function runRemux(blob: Blob, format: OutputFormat): Promise<RemuxResult | null> {
  const target = new BufferTarget();
  const outputFormat =
    format === 'mp4'
      ? new Mp4OutputFormat({ fastStart: 'in-memory' })
      : new WebMOutputFormat();

  const input = new Input({
    source: new BlobSource(blob),
    formats: [MP4, WEBM],
  });

  try {
    const output = new Output({ format: outputFormat, target });
    const conversion = await Conversion.init({ input, output });
    if (!conversion.isValid) {
      return null;
    }
    await conversion.execute();
    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) {
      return null;
    }
    const mimeType = format === 'mp4' ? 'video/mp4' : 'video/webm';
    return {
      blob: new Blob([buffer], { type: mimeType }),
      mimeType,
      remuxed: true,
    };
  } finally {
    try {
      input.dispose();
    } catch {
      // ignore disposal errors
    }
  }
}

/**
 * Losslessly remuxes a MediaRecorder Blob so desktop and mobile players get full
 * duration metadata and random-access seek indices:
 * - MP4: non-fragmented container with `moov` placed at the front (`fastStart: 'in-memory'`).
 * - WebM: complete `Duration` and `Cues` index table.
 *
 * Never throws or drops a recording: if remuxing into the requested format fails
 * (for example, an older browser recorded WebM when MP4 was requested), falls back
 * to a seekable WebM remux and finally to the raw recorded Blob.
 */
export async function remuxForSeekability(
  blob: Blob,
  sourceMimeType: string,
  targetFormat: OutputFormat,
): Promise<RemuxResult> {
  if (!blob || blob.size === 0) {
    return { blob, mimeType: sourceMimeType, remuxed: false };
  }

  try {
    const primary = await runRemux(blob, targetFormat);
    if (primary) {
      return primary;
    }
  } catch {
    // Fall through to safe fallback
  }

  if (targetFormat === 'mp4') {
    try {
      const webmFallback = await runRemux(blob, 'webm');
      if (webmFallback) {
        return webmFallback;
      }
    } catch {
      // Fall through to original blob
    }
  }

  return { blob, mimeType: sourceMimeType, remuxed: false };
}
