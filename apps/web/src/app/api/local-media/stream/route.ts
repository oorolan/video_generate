import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { parseLocalAssetUri } from "@video-gen/shared";
import { resolveLocalAssetFsPath } from "@video-gen/shared/localMediaNode";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

function mimeTypeFromFilename(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".mp4":
    case ".m4v":
      return "video/mp4";
    case ".mov":
      return "video/quicktime";
    case ".webm":
      return "video/webm";
    case ".mkv":
      return "video/x-matroska";
    case ".mp3":
      return "audio/mpeg";
    case ".wav":
      return "audio/wav";
    case ".m4a":
      return "audio/mp4";
    case ".ogg":
    case ".opus":
      return "audio/ogg";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".svg":
      return "image/svg+xml";
    default:
      return "application/octet-stream";
  }
}

export async function GET(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const uri = searchParams.get("uri");
  if (!uri) return NextResponse.json({ error: "Falta parámetro uri" }, { status: 400 });

  const relPosix = parseLocalAssetUri(uri);
  if (!relPosix || !relPosix.startsWith(`${user.id}/`)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }

  const absPath = resolveLocalAssetFsPath(uri);
  if (!absPath) return NextResponse.json({ error: "URI inválida" }, { status: 400 });

  let fileStat;
  try {
    fileStat = await stat(absPath);
  } catch {
    return NextResponse.json({ error: "Archivo local no encontrado" }, { status: 404 });
  }

  const totalSize = fileStat.size;
  const contentType = mimeTypeFromFilename(absPath);
  const rangeHeader = req.headers.get("range");

  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(totalSize - 1, Number(match[2])) : totalSize - 1;
      if (start >= totalSize || start > end) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${totalSize}` },
        });
      }
      const chunkSize = end - start + 1;
      const stream = createReadStream(absPath, { start, end });
      return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
        status: 206,
        headers: {
          "Content-Range": `bytes ${start}-${end}/${totalSize}`,
          "Accept-Ranges": "bytes",
          "Content-Length": String(chunkSize),
          "Content-Type": contentType,
          "Cache-Control": "private, max-age=3600",
        },
      });
    }
  }

  const stream = createReadStream(absPath);
  return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
    status: 200,
    headers: {
      "Accept-Ranges": "bytes",
      "Content-Length": String(totalSize),
      "Content-Type": contentType,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
