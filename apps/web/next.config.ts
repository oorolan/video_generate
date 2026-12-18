import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// Load monorepo root .env.local / .env in local development so users only edit one file
for (const filename of [".env.local", ".env"]) {
  const rootEnvPath = path.resolve(__dirname, "../../", filename);
  if (!existsSync(rootEnvPath)) continue;
  const content = readFileSync(rootEnvPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

const resolvedSupabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const resolvedSupabaseAnon =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.resolve(__dirname, "../../"),
  transpilePackages: ["@video-gen/shared", "@video-gen/remotion"],
  serverExternalPackages: ["msedge-tts"],
  images: {
    unoptimized: true,
  },
  env: {
    ...(resolvedSupabaseUrl ? { NEXT_PUBLIC_SUPABASE_URL: resolvedSupabaseUrl } : {}),
    ...(resolvedSupabaseAnon ? { NEXT_PUBLIC_SUPABASE_ANON_KEY: resolvedSupabaseAnon } : {}),
    ...(process.env.NEXT_PUBLIC_APP_URL
      ? { NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL }
      : {}),
  },
};

export default nextConfig;
