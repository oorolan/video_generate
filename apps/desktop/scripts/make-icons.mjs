import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, "../assets");

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
}

function renderLogoRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const pad = size * 0.06;
  const r = size * 0.22;
  const min = pad;
  const max = size - pad;

  const pointInRoundedBox = (x, y) => {
    if (x < min || x > max || y < min || y > max) return false;
    const cx = x < min + r ? min + r : x > max - r ? max - r : x;
    const cy = y < min + r ? min + r : y > max - r ? max - r : y;
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= r * r;
  };

  // White play triangle centered slightly right
  const ax = size * 0.39;
  const ay = size * 0.3;
  const bx = size * 0.39;
  const by = size * 0.7;
  const cx = size * 0.7;
  const cy = size * 0.5;

  const sign = (x1, y1, x2, y2, x3, y3) => (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3);
  const pointInPlay = (x, y) => {
    const d1 = sign(x, y, ax, ay, bx, by);
    const d2 = sign(x, y, bx, by, cx, cy);
    const d3 = sign(x, y, cx, cy, ax, ay);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      if (!pointInRoundedBox(x + 0.5, y + 0.5)) {
        buf[idx + 3] = 0;
        continue;
      }
      if (pointInPlay(x + 0.5, y + 0.5)) {
        buf[idx] = 255;
        buf[idx + 1] = 255;
        buf[idx + 2] = 255;
        buf[idx + 3] = 255;
      } else {
        // Vertical gradient from #2563EB to #1D4ED8
        const t = y / size;
        buf[idx] = Math.round(37 - t * 8);
        buf[idx + 1] = Math.round(99 - t * 21);
        buf[idx + 2] = Math.round(235 - t * 19);
        buf[idx + 3] = 255;
      }
    }
  }
  return buf;
}

function encodeIcoFromPngs(entries) {
  // ICONDIR header (6 bytes) + entries (16 bytes each)
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // 1 = ICO
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;
  for (const e of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = e.size >= 256 ? 0 : e.size;
    dir[1] = e.size >= 256 ? 0 : e.size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(e.png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += e.png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

mkdirSync(assetsDir, { recursive: true });

const png256 = encodePng(256, 256, renderLogoRgba(256));
const png48 = encodePng(48, 48, renderLogoRgba(48));
const png32 = encodePng(32, 32, renderLogoRgba(32));
const ico = encodeIcoFromPngs([
  { size: 256, png: png256 },
  { size: 48, png: png48 },
  { size: 32, png: png32 },
]);

writeFileSync(path.join(assetsDir, "icon.png"), png256);
writeFileSync(path.join(assetsDir, "tray.png"), png32);
writeFileSync(path.join(assetsDir, "icon.ico"), ico);
console.log("Generated VideoForge Desktop icons in", assetsDir);
