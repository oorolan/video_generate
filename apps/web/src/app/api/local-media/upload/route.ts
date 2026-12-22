import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { NextResponse } from "next/server";
import {
  UploadedMediaKindSchema,
  buildLocalAssetUri,
  parseLocalAssetUri,
} from "@video-gen/shared";
import {
  resolveLocalAssetFsPath,
  resolveLocalMediaRoot,
} from "@video-gen/shared/localMediaNode";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

function sanitizeFileName(rawName: string): string {
  const base = path.basename(rawName || "archivo")
    .replace(/[^\w.\-() ]+/g, "_")
    .replace(/\s+/g, "_");
  return base.slice(0, 100) || "archivo";
}

function inferKindFromMimeOrExt(mime: string, fileName: string): "video" | "image" | "audio" {
  const lower = `${mime} ${fileName}`.toLowerCase();
  if (lower.includes("video/") || /\.(mp4|mov|mkv|webm|avi|m4v)\b/.test(lower)) {
    return "video";
  }
  if (lower.includes("audio/") || /\.(mp3|wav|m4a|aac|ogg|flac|opus)\b/.test(lower)) {
    return "audio";
  }
  return "image";
}

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  if (!req.body) {
    return NextResponse.json({ error: "No se recibió contenido del archivo." }, { status: 400 });
  }

  const rawName = decodeURIComponent(req.headers.get("x-file-name") || "archivo");
  const safeName = sanitizeFileName(rawName);
  const mimeType = (req.headers.get("x-mime-type") || "application/octet-stream").slice(0, 120);
  const rawKind = req.headers.get("x-file-kind")?.trim();
  const parsedKind = rawKind ? UploadedMediaKindSchema.safeParse(rawKind) : null;
  const kind = parsedKind?.success ? parsedKind.data : inferKindFromMimeOrExt(mimeType, safeName);

  const id = randomUUID();
  const relPosix = `${user.id}/${id}-${safeName}`;
  const rootDir = resolveLocalMediaRoot();
  const absPath = path.join(rootDir, user.id, `${id}-${safeName}`);

  await mkdir(path.dirname(absPath), { recursive: true });

  try {
    const nodeStream = Readable.fromWeb(req.body as import("node:stream/web").ReadableStream);
    await pipeline(nodeStream, createWriteStream(absPath));
    const info = await stat(absPath);
    if (info.size === 0) {
      await unlink(absPath).catch(() => undefined);
      return NextResponse.json({ error: "El archivo subido está vacío." }, { status: 400 });
    }

    return NextResponse.json(
      {
        asset: {
          id,
          name: rawName,
          kind,
          localUri: buildLocalAssetUri(relPosix),
          mimeType,
          sizeBytes: info.size,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    await unlink(absPath).catch(() => undefined);
    return NextResponse.json(
      { error: `Error guardando archivo local: ${(err as Error).message}` },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const uri = searchParams.get("uri");
  if (!uri) return NextResponse.json({ error: "Falta uri" }, { status: 400 });

  const relPosix = parseLocalAssetUri(uri);
  if (!relPosix || !relPosix.startsWith(`${user.id}/`)) {
    return NextResponse.json({ error: "Acceso denegado" }, { status: 403 });
  }

  const absPath = resolveLocalAssetFsPath(uri);
  if (!absPath) return NextResponse.json({ error: "URI inválida" }, { status: 400 });

  await unlink(absPath).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
