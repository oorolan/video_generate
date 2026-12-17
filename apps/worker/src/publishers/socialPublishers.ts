import type { SocialPlatform } from "@video-gen/shared";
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
  videoUrl: string;
  title: string;
  caption: string;
  hashtags: string[];
  socialAccountId?: string | null;
}

export interface PublishOutput {
  externalPostId: string;
  externalPostUrl: string;
  payload: Record<string, unknown>;
}

async function refreshGoogleTokenIfNeeded(account: {
  id: string;
  encrypted_access_token: string;
  encrypted_refresh_token: string | null;
  token_expires_at: string | null;
}): Promise<string> {
  const accessToken = decryptSecret(account.encrypted_access_token, workerEnv.tokenEncryptionKey);
  if (!account.token_expires_at || !account.encrypted_refresh_token) return accessToken;

  const expiresMs = new Date(account.token_expires_at).getTime();
  if (expiresMs - Date.now() > 60_000) return accessToken;

  const refreshToken = decryptSecret(
    account.encrypted_refresh_token,
    workerEnv.tokenEncryptionKey,
  );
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
    await supabase
      .from("social_accounts")
      .update({
        is_active: false,
        metadata: { needsReauth: true, lastRefreshError: errText.slice(0, 300) },
      })
      .eq("id", account.id);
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
  const tagsWithShorts = input.hashtags.some((h) => h.toLowerCase() === "#shorts" || h.toLowerCase() === "shorts")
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
    const videoRes = await fetch(input.videoUrl);
    if (!videoRes.ok) throw new Error(`No se pudo descargar el MP4 para YouTube (${videoRes.status})`);
    const videoBuf = Buffer.from(await videoRes.arrayBuffer());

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
      externalPostUrl: `https://youtube.com/shorts/${uploaded.id}`,
      payload: uploaded as unknown as Record<string, unknown>,
    };
  }

  throw new Error(`Plataforma no soportada: ${input.platform}. Este proyecto está configurado solo para YouTube.`);
}
