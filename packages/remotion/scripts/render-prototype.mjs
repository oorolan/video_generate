// Isolated prototype renderer. Does NOT touch the production pipeline.
// Usage:
//   node scripts/render-prototype.mjs still <comp> <outDir> <f1,f2,...>
//   node scripts/render-prototype.mjs video <comp> <outFile> [frames=0-239]
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { bundle } = require("@remotion/bundler");
const { renderStill, renderMedia, selectComposition } = require("@remotion/renderer");

const [mode, comp, out, extra] = process.argv.slice(2);
const entry = path.resolve(here, "../src/prototype/entry.tsx");
const publicDir = path.resolve(here, "../prototype-public");
fs.mkdirSync(publicDir, { recursive: true });

const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE || undefined;

console.log("[proto] bundling...");
const t0 = Date.now();
const serveUrl = await bundle({
  entryPoint: entry,
  publicDir,
  // The sources use NodeNext-style "./x.js" imports that point at .ts/.tsx files.
  webpackOverride: (config) => ({
    ...config,
    resolve: {
      ...config.resolve,
      extensionAlias: { ".js": [".ts", ".tsx", ".js"] },
    },
  }),
});
console.log(`[proto] bundled in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

const composition = await selectComposition({
  serveUrl,
  id: comp,
  browserExecutable,
  chromiumOptions: { gl: process.env.REMOTION_GL || "angle" },
});

if (mode === "still") {
  fs.mkdirSync(out, { recursive: true });
  const frames = extra.split(",").map((n) => Number(n));
  for (const f of frames) {
    const output = path.join(out, `${comp}-f${String(f).padStart(3, "0")}.png`);
    await renderStill({
      serveUrl,
      composition,
      frame: f,
      output,
      browserExecutable,
      chromiumOptions: { gl: process.env.REMOTION_GL || "angle" },
      imageFormat: "png",
    });
    console.log("[proto] still", output);
  }
} else if (mode === "video") {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const frameRange = extra && extra.includes("-") ? extra.split("-").map(Number) : undefined;
  const t1 = Date.now();
  const binariesDirectory = process.env.REMOTION_BINARIES_DIR || undefined;
  const sfxWav = path.join(publicDir, "alex-run-sfx.wav");
  const muxExternally = Boolean(binariesDirectory && comp === "AlexRunPrototype" && fs.existsSync(sfxWav) && !frameRange);
  const rawOut = muxExternally ? `${out}.muted.mp4` : out;
  try {
    await renderMedia({
      serveUrl,
      composition,
      codec: "h264",
      outputLocation: rawOut,
      browserExecutable,
      muted: muxExternally,
      ...(binariesDirectory ? { binariesDirectory } : {}),
      chromiumOptions: { gl: process.env.REMOTION_GL || "angle" },
      crf: 17,
      pixelFormat: "yuv420p",
      concurrency: Number(process.env.PROTO_CONCURRENCY || 2),
      logLevel: process.env.PROTO_LOG || "info",
      ...(frameRange ? { frameRange } : {}),
      onProgress: ({ progress, renderedFrames, encodedFrames, stitchStage }) => {
        const pct = Math.round(progress * 100);
        if (pct % 10 === 0 || renderedFrames === composition.durationInFrames) {
          console.log(`[proto] ${pct}% (rendered=${renderedFrames} encoded=${encodedFrames} stage=${stitchStage})`);
        }
      },
    });
    if (muxExternally) {
      const ffmpegBin = path.join(binariesDirectory, "ffmpeg.exe");
      execFileSync(ffmpegBin, [
        "-y",
        "-i",
        rawOut,
        "-i",
        sfxWav,
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-shortest",
        out,
      ]);
      fs.rmSync(rawOut, { force: true });
    }
    console.log(`[proto] video done in ${((Date.now() - t1) / 1000).toFixed(1)}s -> ${out}`);
  } catch (err) {
    console.error("[proto] renderMedia error:", err?.stack || err);
    process.exit(1);
  }
}
process.exit(0);
