import { readFile } from "node:fs/promises";
import { isLocalAssetUri, type SocialPlatform } from "@video-gen/shared";
import { resolveLocalAssetFsPath } from "@video-gen/shared/localMediaNode";
import { decryptSecret, encryptSecret } from "@video-gen/shared/crypto";
import { workerEnv } from "../env.js";
import { getSupabaseAdmin } from "../supabase.js";
import { getActiveUserKeys } from "../userKeysContext.js";

export interface PublishInput {
  publishJobId: string;
  userId: string;
  platform: SocialPlatform;
  dryRun: boolean;
  privacyStatus?: "private" | "unlisted" | "public";
  isLongForm?: boolean;
  videoUrl: string;
  title: string;
  caption: string;
  hashtags: string[];
  socialAccountId?: string | null;
}

async function loadVideoBufferForUpload(videoUrl: string): Promise<Buffer> {
  if (isLocalAssetUri(videoUrl)) {
    const absPath = resolveLocalAssetFsPath(videoUrl);
    if (!absPath) throw new Error("Ruta de video local inválida para YouTube.");
    return readFile(absPath);
  }
  if (videoUrl.startsWith("/api/local-media/stream?")) {
    const url = new URL(videoUrl, "http://localhost");
    const uri = url.searchParams.get("uri");
    const absPath = uri ? resolveLocalAssetFsPath(uri) : null;
    if (!absPath) throw new Error("Archivo local de video no encontrado para YouTube.");
    return readFile(absPath);
  }
  const videoRes = await fetch(videoUrl);
  if (!videoRes.ok) throw new Error(`No se pudo descargar el MP4 para YouTube (${videoRes.status})`);
  return Buffer.from(await videoRes.arrayBuffer());
}

export interface PublishOutput {
  externalPostId: string;
  externalPostUrl: string;
  payload: Record<string, unknown>;
}

async function markAccountNeedsReauth(accountId: string, reason: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  await supabase
    .from("social_accounts")
    .update({
      is_active: false,
      metadata: { needsReauth: true, lastRefreshError: reason.slice(0, 300) },
    })
    .eq("id", accountId);
}

async function refreshGoogleTokenIfNeeded(account: {
  id: string;
  encrypted_access_token: string;
  encrypted_refresh_token: string | null;
  token_expires_at: string | null;
}): Promise<string> {
  let accessToken = "";
  try {
    accessToken = decryptSecret(account.encrypted_access_token, workerEnv.tokenEncryptionKey);
  } catch {
    await markAccountNeedsReauth(
      account.id,
      "La credencial de YouTube fue cifrada con una clave anterior. Pulsa Reconectar en Cuentas Sociales.",
    );
    throw new Error(
      "Tu credencial de YouTube ya no se puede descifrar con la clave actual. Reconecta tu canal en /social.",
    );
  }
  if (!account.token_expires_at || !account.encrypted_refresh_token) return accessToken;

  const expiresMs = new Date(account.token_expires_at).getTime();
  if (expiresMs - Date.now() > 60_000) return accessToken;

  let refreshToken = "";
  try {
    refreshToken = decryptSecret(
      account.encrypted_refresh_token,
      workerEnv.tokenEncryptionKey,
    );
  } catch {
    await markAccountNeedsReauth(
      account.id,
      "El refresh token de YouTube fue cifrado con una clave anterior. Pulsa Reconectar en Cuentas Sociales.",
    );
    throw new Error(
      "Tu autorización de YouTube requiere reconexión (clave de cifrado distinta). Reconecta tu canal en /social.",
    );
  }
  const { googleClientId, googleClientSecret } = getActiveUserKeys();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: googleClientId,
      client_secret: googleClientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const supabase = getSupabaseAdmin();
  if (!res.ok) {
    const errText = await res.text();
    await markAccountNeedsReauth(account.id, errText);
    throw new Error(
      "Tu autorización de YouTube expiró o fue revocada. Reconecta tu canal en /social.",
    );
  }
  const json = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (json.access_token) {
    await supabase
      .from("social_accounts")
      .update({
        encrypted_access_token: encryptSecret(json.access_token, workerEnv.tokenEncryptionKey),
        encrypted_refresh_token: json.refresh_token
          ? encryptSecret(json.refresh_token, workerEnv.tokenEncryptionKey)
          : account.encrypted_refresh_token,
        token_expires_at: json.expires_in
          ? new Date(Date.now() + json.expires_in * 1000).toISOString()
          : null,
        metadata: { needsReauth: false },
      })
      .eq("id", account.id);
  }
  return json.access_token || accessToken;
}

export async function publishToPlatform(input: PublishInput): Promise<PublishOutput> {
  const tagsWithShorts =
    input.isLongForm ||
    input.hashtags.some((h) => h.toLowerCase() === "#shorts" || h.toLowerCase() === "shorts")
      ? input.hashtags
      : [...input.hashtags, "#Shorts"];
  const fullCaption = `${input.caption}\n\n${tagsWithShorts.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}`.trim();

  if (input.dryRun) {
    const fakeId = `dryrun-${input.platform}-${Date.now()}`;
    return {
      externalPostId: fakeId,
      externalPostUrl: `https://dry-run.videoforge.local/${input.platform}/${fakeId}`,
      payload: {
        mode: "dry_run",
        platform: input.platform,
        title: input.title,
        caption: fullCaption,
        videoUrl: input.videoUrl,
        simulatedAt: new Date().toISOString(),
      },
    };
  }

  const supabase = getSupabaseAdmin();
  const query = supabase
    .from("social_accounts")
    .select("*")
    .eq("user_id", input.userId)
    .eq("platform", input.platform)
    .eq("is_active", true);

  const { data: account } = input.socialAccountId
    ? await query.eq("id", input.socialAccountId).maybeSingle()
    : await query.limit(1).maybeSingle();

  if (!account) {
    throw new Error(
      `No hay cuenta OAuth activa conectada para ${input.platform}. Conéctala en Cuentas Sociales o activa Dry-Run.`,
    );
  }

  if (input.platform === "youtube") {
    const token = await refreshGoogleTokenIfNeeded(account);
    const videoBuf = await loadVideoBufferForUpload(input.videoUrl);

    const initRes = await fetch(
      "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(videoBuf.byteLength),
          "X-Upload-Content-Type": "video/mp4",
        },
        body: JSON.stringify({
          snippet: {
            title: input.title.slice(0, 100),
            description: fullCaption,
            tags: input.hashtags.map((h) => h.replace(/^#/, "")),
            categoryId: "22",
          },
          status: {
            privacyStatus: input.privacyStatus || workerEnv.youtubeDefaultPrivacy,
            selfDeclaredMadeForKids: false,
          },
        }),
      },
    );
    if (!initRes.ok) {
      throw new Error(`YouTube init error (${initRes.status}): ${await initRes.text()}`);
    }
    const uploadUrl = initRes.headers.get("location");
    if (!uploadUrl) throw new Error("YouTube no devolvió header location para subida resumable");

    const putRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4" },
      body: videoBuf,
    });
    if (!putRes.ok) {
      throw new Error(`YouTube upload error (${putRes.status}): ${await putRes.text()}`);
    }
    const uploaded = (await putRes.json()) as { id: string };
    return {
      externalPostId: uploaded.id,
      externalPostUrl: input.isLongForm
        ? `https://www.youtube.com/watch?v=${uploaded.id}`
        : `https://youtube.com/shorts/${uploaded.id}`,
      payload: uploaded as unknown as Record<string, unknown>,
    };
  }

  throw new Error(`Plataforma no soportada: ${input.platform}. Este proyecto está configurado solo para YouTube.`);
}
