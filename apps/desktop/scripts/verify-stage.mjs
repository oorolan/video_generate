import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(desktopDir, "../..");
const stageDir = path.join(desktopDir, "stage");
const electronExe = path.join(repoRoot, "node_modules/electron/dist/electron.exe");

const script = `
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const stageDir = ${JSON.stringify(stageDir)};
const wReq = createRequire(path.join(stageDir, "worker/package.json"));
for (const pkg of [
  "@google/genai",
  "@supabase/supabase-js",
  "msedge-tts",
  "zod",
  "dotenv",
  "ffmpeg-static",
  "hyperframes",
  "@video-gen/shared",
]) {
  const pkgJsonPath = path.join(stageDir, "worker/node_modules", ...pkg.split("/"), "package.json");
  if (!fs.existsSync(pkgJsonPath)) {
    throw new Error("Missing staged worker package: " + pkgJsonPath);
  }
  wReq.resolve(pkg === "hyperframes" ? "hyperframes/package.json" : pkg);
}
console.log("Worker modules resolved: OK");
console.log("Web server.js:", fs.existsSync(path.join(stageDir, "web/apps/web/server.js")));
console.log("Web .next/static:", fs.existsSync(path.join(stageDir, "web/apps/web/.next/static")));
console.log("Node 22:", fs.existsSync(path.join(stageDir, "bin/node.exe")));
console.log("FFmpeg:", fs.existsSync(path.join(stageDir, "bin/ffmpeg.exe")));
console.log("FFprobe:", fs.existsSync(path.join(stageDir, "bin/ffprobe.exe")));
console.log("Chromium:", fs.existsSync(path.join(stageDir, "chromium-browser/chrome-headless-shell/chrome-headless-shell.exe")));
`;

if (!existsSync(electronExe)) {
  throw new Error(`Electron binary not found at ${electronExe}`);
}

const out = execFileSync(electronExe, ["-e", script], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  encoding: "utf8",
});
console.log(out);
