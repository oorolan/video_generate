import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { encryptSecret } from "@video-gen/shared/crypto";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveRequestBaseUrl, resolveYouTubeRedirectUri } from "@/lib/oauthRedirect";
import { getTokenEncryptionKey, getUserResolvedKeys } from "@/lib/userApiKeys";

const FALLBACK_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function GET(req: Request) {
  const baseUrl = resolveRequestBaseUrl(req);
  const { searchParams } = new URL(req.url);

  const oauthError = searchParams.get("error");
  if (oauthError) {
    return NextResponse.redirect(
      new URL(`/social?error=${encodeURIComponent(`Google OAuth: ${oauthError}`)}`, baseUrl),
    );
  }

  const code = searchParams.get("code");
  const returnedState = searchParams.get("state") || "";
  if (!code || !returnedState) {
    return NextResponse.redirect(new URL("/social?error=OAuth+cancelado+o+incompleto", baseUrl));
  }

  const cookieStore = await cookies();
  const storedState = cookieStore.get("vf_yt_oauth_state")?.value || "";
  const returnTo = cookieStore.get("vf_yt_oauth_return")?.value === "/settings" ? "/settings" : "/social";
  cookieStore.delete("vf_yt_oauth_state");
  cookieStore.delete("vf_yt_oauth_return");

  if (!storedState || !safeCompare(returnedState, storedState)) {
    return NextResponse.redirect(new URL(`${returnTo}?error=Estado+OAuth+inválido+(CSRF)`, baseUrl));
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !storedState.startsWith(`${user.id}.`)) {
    return NextResponse.redirect(new URL("/login", baseUrl));
  }

  const userKeys = await getUserResolvedKeys(supabase, user.id);
  const redirectUri = resolveYouTubeRedirectUri(baseUrl, userKeys.googleRedirectUri);

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: userKeys.googleClientId,
      client_secret: userKeys.googleClientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    return NextResponse.redirect(new URL(`${returnTo}?error=Error+intercambiando+token+Google`, baseUrl));
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };

  if (tokenJson.scope && !tokenJson.scope.includes("youtube.upload")) {
    return NextResponse.redirect(
      new URL("/social?error=Debes+aceptar+el+permiso+de+subida+a+YouTube", baseUrl),
    );
  }

  const chRes = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
    { headers: { Authorization: `Bearer ${tokenJson.access_token}` } },
  );
  if (!chRes.ok) {
    return NextResponse.redirect(
      new URL("/social?error=No+se+pudo+consultar+tu+canal+de+YouTube", baseUrl),
    );
  }

  const chJson = (await chRes.json()) as {
    items?: Array<{ id: string; snippet?: { title?: string } }>;
  };
  const channel = chJson.items?.[0];
  if (!channel?.id) {
    return NextResponse.redirect(
      new URL("/social?error=Esta+cuenta+de+Google+no+tiene+un+canal+de+YouTube+activo", baseUrl),
    );
  }

  const key = getTokenEncryptionKey();

  // Preserve existing refresh_token if Google omitted it on re-consent
  const { data: existingAcc } = await supabase
    .from("social_accounts")
    .select("encrypted_refresh_token")
    .eq("user_id", user.id)
    .eq("platform", "youtube")
    .eq("external_account_id", channel.id)
    .maybeSingle();

  const encryptedRefresh = tokenJson.refresh_token
    ? encryptSecret(tokenJson.refresh_token, key)
    : existingAcc?.encrypted_refresh_token ?? null;

  const { error: upsertErr } = await supabase.from("social_accounts").upsert(
    {
      user_id: user.id,
      platform: "youtube",
      account_name: channel.snippet?.title || "Canal de YouTube",
      external_account_id: channel.id,
      encrypted_access_token: encryptSecret(tokenJson.access_token, key),
      encrypted_refresh_token: encryptedRefresh,
      token_expires_at: tokenJson.expires_in
        ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
        : null,
      metadata: {
        needsReauth: false,
        grantedScope: tokenJson.scope || "",
      },
      is_active: true,
    },
    { onConflict: "user_id,platform,external_account_id" },
  );

  if (upsertErr) {
    return NextResponse.redirect(
      new URL(`${returnTo}?error=${encodeURIComponent(upsertErr.message)}`, baseUrl),
    );
  }

  return NextResponse.redirect(new URL(`${returnTo}?connected=youtube`, baseUrl));
}
