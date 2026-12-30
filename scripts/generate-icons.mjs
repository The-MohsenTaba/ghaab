import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/icons');
mkdirSync(outDir, { recursive: true });

// Precompute CRC32 lookup table for PNG chunks
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function roundedRectSdf(px, py, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(px - cx) - (halfW - radius);
  const dy = Math.abs(py - cy) - (halfH - radius);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return outside + inside - radius;
}

function composite(dst, idx, r, g, b, alpha) {
  const a = clamp01(alpha);
  const invA = 1 - a;
  const dr = dst[idx];
  const dg = dst[idx + 1];
  const db = dst[idx + 2];
  const da = dst[idx + 3] / 255;

  const outA = a + da * invA;
  if (outA <= 0) {
    dst[idx] = 0;
    dst[idx + 1] = 0;
    dst[idx + 2] = 0;
    dst[idx + 3] = 0;
    return;
  }

  dst[idx] = Math.round((r * a + dr * da * invA) / outA);
  dst[idx + 1] = Math.round((g * a + dg * da * invA) / outA);
  dst[idx + 2] = Math.round((b * a + db * da * invA) / outA);
  dst[idx + 3] = Math.round(outA * 255);
}

/**
 * Draws the Ghab icon:
 * - Warm dark charcoal rounded square (#161618)
 * - Crisp off-white viewfinder frame border (#F3F1EC)
 * - Precision crimson recording circle (#D93025) centered inside
 */
function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;

  // Geometry in normalized coordinates (0..1)
  const bgHalf = size * 0.45;
  const bgRadius = size * 0.22;

  const frameHalfW = size * 0.31;
  const frameHalfH = size * 0.25;
  const frameRadius = size * 0.065;
  const frameStroke = Math.max(1.15, size * 0.055);

  const dotRadius = size * 0.145;
  const innerRing = size * 0.175;

  // Supersample 4x4 for razor-sharp anti-aliasing at 16px and 128px
  const samples = size <= 32 ? 4 : 3;
  const invSamples = 1 / (samples * samples);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;

          const pixel = [0, 0, 0, 0];

          // Base dark rounded square
          const bgDist = roundedRectSdf(px, py, cx, cy, bgHalf, bgHalf, bgRadius);
          if (bgDist < 0.6) {
            const bgAlpha = clamp01(0.5 - bgDist);
            // Subtle top-to-bottom sheen inside charcoal tile
            const t = clamp01(py / size);
            const baseR = Math.round(30 - t * 10);
            const baseG = Math.round(30 - t * 10);
            const baseB = Math.round(34 - t * 12);
            composite(pixel, 0, baseR, baseG, baseB, bgAlpha);

            // Subtle inner highlight border on container
            const edgeDist = Math.abs(bgDist + 0.8);
            if (edgeDist < 0.9) {
              composite(pixel, 0, 255, 255, 255, clamp01(0.9 - edgeDist) * 0.09);
            }
          }

          // Viewfinder frame stroke (#F4F2ED)
          const fDist = roundedRectSdf(px, py, cx, cy, frameHalfW, frameHalfH, frameRadius);
          const strokeDist = Math.abs(fDist) - frameStroke / 2;
          if (strokeDist < 0.6) {
            const sAlpha = clamp01(0.5 - strokeDist);
            composite(pixel, 0, 244, 242, 237, sAlpha);
          }

          // Slight dark halo between viewfinder and dot on larger sizes
          const cDist = Math.hypot(px - cx, py - cy);
          if (size >= 32 && cDist - innerRing < 0.6) {
            composite(pixel, 0, 22, 22, 24, clamp01(0.5 - (cDist - innerRing)) * 0.45);
          }

          // Crimson recording dot (#D93025)
          const dDist = cDist - dotRadius;
          if (dDist < 0.6) {
            const dAlpha = clamp01(0.5 - dDist);
            const glow = clamp01(1 - cDist / dotRadius) * 0.14;
            composite(
              pixel,
              0,
              Math.min(255, Math.round(217 + glow * 45)),
              Math.min(255, Math.round(48 + glow * 32)),
              Math.min(255, Math.round(37 + glow * 26)),
              dAlpha,
            );
          }

          const a = pixel[3] / 255;
          sumR += pixel[0] * a;
          sumG += pixel[1] * a;
          sumB += pixel[2] * a;
          sumA += a;
        }
      }

      const idx = (y * size + x) * 4;
      const outA = sumA * invSamples;
      if (outA > 0) {
        rgba[idx] = Math.round(sumR / sumA);
        rgba[idx + 1] = Math.round(sumG / sumA);
        rgba[idx + 2] = Math.round(sumB / sumA);
        rgba[idx + 3] = Math.round(outA * 255);
      }
    }
  }

  return encodePng(size, size, rgba);
}

const sizes = [16, 32, 48, 128];
for (const size of sizes) {
  const png = renderIcon(size);
  writeFileSync(resolve(outDir, `icon${size}.png`), png);
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="128" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#1E1E22"/>
      <stop offset="1" stop-color="#141416"/>
    </linearGradient>
  </defs>
  <rect x="6.4" y="6.4" width="115.2" height="115.2" rx="28" fill="url(#bg)"/>
  <rect x="7.4" y="7.4" width="113.2" height="113.2" rx="27" stroke="rgba(255,255,255,0.09)" stroke-width="1.5"/>
  <rect x="24.3" y="32" width="79.4" height="64" rx="8.4" stroke="#F4F2ED" stroke-width="7"/>
  <circle cx="64" cy="64" r="18.6" fill="#D93025"/>
</svg>
`;
writeFileSync(resolve(outDir, 'icon.svg'), svg, 'utf8');

console.log(`Generated icons (${sizes.join(', ')}) + icon.svg in ${outDir}`);
