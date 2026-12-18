// Motion/quality metrics for a rendered MP4 (objective, reproducible).
// Usage: node scripts/measure-motion.mjs <video.mp4> <label> <out.json>
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [video, label = "video", outJson] = process.argv.slice(2);
const FFMPEG =
  process.env.FFMPEG_PATH ||
  "C:\\Users\\user\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-8.1-full_build\\bin\\ffmpeg.exe";
const W = 270;
const H = 480;
const FRAME = W * H;

// 1. container facts ---------------------------------------------------------
const info = spawnSync(FFMPEG, ["-hide_banner", "-i", video], { encoding: "utf8" });
const text = info.stderr || "";
const dur = /Duration: (\d+):(\d+):([\d.]+)/.exec(text);
const durationS = dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : null;
const vstream = /Stream #\d+:\d+.*Video: ([^,]+).*?, (\d+)x(\d+).*?, ([\d.]+) fps/.exec(text);
const astream = /Stream #\d+:\d+.*Audio: ([^,]+), (\d+) Hz, (\w+)/.exec(text);

// 2. decode to small gray frames --------------------------------------------
const frames = await new Promise((resolve, reject) => {
  const p = spawn(FFMPEG, ["-v", "error", "-i", video, "-vf", `scale=${W}:${H}:flags=area,format=gray`, "-f", "rawvideo", "-"]);
  const chunks = [];
  p.stdout.on("data", (c) => chunks.push(c));
  p.on("error", reject);
  p.on("close", () => {
    const all = Buffer.concat(chunks);
    const n = Math.floor(all.length / FRAME);
    const out = [];
    for (let i = 0; i < n; i++) out.push(all.subarray(i * FRAME, (i + 1) * FRAME));
    resolve(out);
  });
});

// 3. frame differencing ------------------------------------------------------
const GX = 3;
const GY = 5;
const bandsDef = [
  ["sky", 0, 0.33],
  ["mid", 0.33, 0.7],
  ["ground", 0.7, 1],
];
const perFrame = [];
const cellSum = Array.from({ length: GY }, () => Array(GX).fill(0));
const bandSum = { sky: 0, mid: 0, ground: 0 };
let dup = 0;
let frozen = 0;
for (let i = 1; i < frames.length; i++) {
  const a = frames[i - 1];
  const b = frames[i];
  let tot = 0;
  let changed = 0;
  const cell = Array.from({ length: GY }, () => Array(GX).fill(0));
  const band = { sky: 0, mid: 0, ground: 0 };
  const bandCount = { sky: 0, mid: 0, ground: 0 };
  for (let y = 0; y < H; y++) {
    const cy = Math.min(GY - 1, Math.floor((y / H) * GY));
    const fy = y / H;
    const bn = fy < 0.33 ? "sky" : fy < 0.7 ? "mid" : "ground";
    for (let x = 0; x < W; x++) {
      const d = Math.abs(a[y * W + x] - b[y * W + x]);
      tot += d;
      if (d > 8) changed++;
      cell[cy][Math.min(GX - 1, Math.floor((x / W) * GX))] += d;
      band[bn] += d;
      bandCount[bn]++;
    }
  }
  const mad = tot / FRAME;
  if (mad === 0) dup++;
  if (mad < 0.25) frozen++;
  const cellPx = FRAME / (GX * GY);
  for (let cy = 0; cy < GY; cy++) for (let cx = 0; cx < GX; cx++) cellSum[cy][cx] += cell[cy][cx] / cellPx;
  for (const k of Object.keys(band)) bandSum[k] += band[k] / bandCount[k];
  perFrame.push({ i, mad: +mad.toFixed(3), active: +((changed / FRAME) * 100).toFixed(2) });
}
const nPairs = Math.max(1, frames.length - 1);
const cellAvg = cellSum.map((r) => r.map((v) => +(v / nPairs).toFixed(2)));
const bandAvg = Object.fromEntries(Object.entries(bandSum).map(([k, v]) => [k, +(v / nPairs).toFixed(2)]));
const mads = perFrame.map((p) => p.mad);
const mean = mads.reduce((s, v) => s + v, 0) / Math.max(1, mads.length);
const sorted = [...mads].sort((x, y) => x - y);

// 4. block-matching horizontal displacement per horizontal band (parallax evidence)
const BS = 16;
const SX = 10;
const SY = 3;
const bandDisp = Array.from({ length: 6 }, () => ({ sum: 0, n: 0, moving: 0 }));
for (let i = 1; i < frames.length; i += 3) {
  const a = frames[i - 1];
  const b = frames[i];
  for (let by = 0; by + BS <= H; by += BS) {
    const band = Math.min(5, Math.floor(((by + BS / 2) / H) * 6));
    for (let bx = SX; bx + BS + SX <= W; bx += BS * 2) {
      let best = Infinity;
      let bestDx = 0;
      let zeroCost = 0;
      for (let dy = -SY; dy <= SY; dy++) {
        const yy = by + dy;
        if (yy < 0 || yy + BS > H) continue;
        for (let dx = -SX; dx <= SX; dx++) {
          let cost = 0;
          for (let y = 0; y < BS; y += 2) {
            const ra = (by + y) * W + bx;
            const rb = (yy + y) * W + bx + dx;
            for (let x = 0; x < BS; x += 2) cost += Math.abs(a[ra + x] - b[rb + x]);
          }
          if (dx === 0 && dy === 0) zeroCost = cost;
          if (cost < best) {
            best = cost;
            bestDx = dx;
          }
        }
      }
      // ignore flat blocks (no texture)
      if (zeroCost < 40 && best < 40) continue;
      bandDisp[band].sum += Math.abs(bestDx);
      bandDisp[band].n++;
      if (Math.abs(bestDx) >= 1) bandDisp[band].moving++;
    }
  }
}
const parallax = bandDisp.map((d, k) => ({
  band: `${Math.round((k / 6) * 100)}-${Math.round(((k + 1) / 6) * 100)}% alto`,
  px_per_frame_1080: d.n ? +((d.sum / d.n) * (1080 / W)).toFixed(2) : 0,
  blocks_moving_pct: d.n ? +((d.moving / d.n) * 100).toFixed(0) : 0,
}));

// 5. audio facts ------------------------------------------------------------
let audio = null;
if (astream) {
  const vol = spawnSync(FFMPEG, ["-hide_banner", "-i", video, "-vn", "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" });
  const sil = spawnSync(FFMPEG, ["-hide_banner", "-i", video, "-vn", "-af", "silencedetect=n=-50dB:d=0.4", "-f", "null", "-"], { encoding: "utf8" });
  const mean_v = /mean_volume: (-?[\d.]+) dB/.exec(vol.stderr || "");
  const max_v = /max_volume: (-?[\d.]+) dB/.exec(vol.stderr || "");
  audio = {
    codec: astream[1],
    sampleRate: Number(astream[2]),
    channels: astream[3],
    meanVolumeDb: mean_v ? Number(mean_v[1]) : null,
    maxVolumeDb: max_v ? Number(max_v[1]) : null,
    silentSegments: ((sil.stderr || "").match(/silence_start/g) || []).length,
  };
}

const result = {
  label,
  file: path.basename(video),
  container: {
    durationS,
    codec: vstream?.[1],
    width: vstream ? Number(vstream[2]) : null,
    height: vstream ? Number(vstream[3]) : null,
    fps: vstream ? Number(vstream[4]) : null,
    decodedFrames: frames.length,
  },
  motion: {
    meanFrameDiff: +mean.toFixed(3),
    medianFrameDiff: +sorted[Math.floor(sorted.length / 2)]?.toFixed(3),
    p10FrameDiff: +sorted[Math.floor(sorted.length * 0.1)]?.toFixed(3),
    maxFrameDiff: +sorted[sorted.length - 1]?.toFixed(3),
    duplicateFrames: dup,
    nearFrozenFrames: frozen,
    nearFrozenPct: +((frozen / nPairs) * 100).toFixed(1),
    meanActiveAreaPct: +(perFrame.reduce((s, p) => s + p.active, 0) / nPairs).toFixed(1),
    bandAvgFrameDiff: bandAvg,
    gridAvgFrameDiff_rows_top_to_bottom: cellAvg,
  },
  parallax,
  audio,
  perFrame,
};
if (outJson) {
  fs.mkdirSync(path.dirname(outJson), { recursive: true });
  fs.writeFileSync(outJson, JSON.stringify(result, null, 1));
}
const { perFrame: _pf, ...brief } = result;
console.log(JSON.stringify(brief, null, 1));
