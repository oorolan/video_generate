import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import {
  isLocalAssetUri,
  renderHyperframesHtmlDocument,
  type RemotionVideoProps,
} from "@video-gen/shared";
import { resolveLocalAssetFsPath } from "@video-gen/shared/localMediaNode";

const require = createRequire(import.meta.url);

function loadLocalGsapCode(): string | undefined {
  try {
    const gsapPath = require.resolve("gsap/dist/gsap.min.js");
    if (existsSync(gsapPath)) {
      return undefined; // async read handled in stageHyperframesProjectDir
    }
  } catch {
    // ignore
  }
  return undefined;
}

async function readBundledGsapMinJs(): Promise<string> {
  const candidates: string[] = [];
  try {
    candidates.push(require.resolve("gsap/dist/gsap.min.js"));
  } catch {
    // ignore
  }
  candidates.push(
    path.resolve(process.cwd(), "node_modules/gsap/dist/gsap.min.js"),
    path.resolve(process.cwd(), "../../node_modules/gsap/dist/gsap.min.js"),
  );
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return readFile(candidate, "utf8");
    }
  }
  return "";
}

/**
 * Materializes a self-contained offline HyperFrames project folder (`index.html`,
 * `hyperframes.json`, and local `assets/`) ready for deterministic Chrome + FFmpeg rendering.
 */
export async function stageHyperframesProjectDir(params: {
  props: RemotionVideoProps;
  outDir: string;
}): Promise<{
  projectDir: string;
  indexPath: string;
  html: string;
  durationSec: number;
  warnings: string[];
}> {
  const projectDir = params.outDir;
  const assetsDir = path.join(projectDir, "assets");
  await mkdir(assetsDir, { recursive: true });

  const stagedAssets = new Map<string, string>();
  let assetCounter = 0;

  const copyLocalToAssets = async (uri: string): Promise<string> => {
    if (!uri) return uri;
    const cached = stagedAssets.get(uri);
    if (cached) return cached;

    let fsSource: string | null = null;
    if (isLocalAssetUri(uri)) {
      fsSource = resolveLocalAssetFsPath(uri);
    } else if (!/^https?:\/\//i.test(uri) && !uri.startsWith("data:") && existsSync(uri)) {
      fsSource = uri;
    }

    if (fsSource && existsSync(fsSource)) {
      assetCounter += 1;
      const ext = path.extname(fsSource) || ".bin";
      const fileName = `asset-${assetCounter}${ext}`;
      await copyFile(fsSource, path.join(assetsDir, fileName));
      const rel = `assets/${fileName}`;
      stagedAssets.set(uri, rel);
      return rel;
    }

    stagedAssets.set(uri, uri);
    return uri;
  };

  for (const scene of params.props.scenes) {
    if (scene.assetUrl) {
      await copyLocalToAssets(scene.assetUrl);
    }
    if (scene.pipCard?.mediaUrl) {
      await copyLocalToAssets(scene.pipCard.mediaUrl);
    }
  }

  void loadLocalGsapCode();
  const gsapInlineCode = await readBundledGsapMinJs();

  const compiled = renderHyperframesHtmlDocument({
    props: params.props,
    rewriteAssetUrl: (uri: string) => stagedAssets.get(uri) ?? uri,
    gsapInlineCode: gsapInlineCode || undefined,
    gsapScriptSrc: gsapInlineCode ? undefined : "assets/gsap.min.js",
    includeAudioElement: false,
  });

  const indexPath = path.join(projectDir, "index.html");
  await writeFile(indexPath, compiled.html, "utf8");
  await writeFile(
    path.join(projectDir, "hyperframes.json"),
    JSON.stringify(
      {
        entry: "index.html",
        width: params.props.width || 1080,
        height: params.props.height || 1920,
        fps: params.props.fps || 30,
        duration: compiled.durationSec,
      },
      null,
      2,
    ),
    "utf8",
  );

  return {
    projectDir,
    indexPath,
    html: compiled.html,
    durationSec: compiled.durationSec,
    warnings: compiled.warnings,
  };
}

