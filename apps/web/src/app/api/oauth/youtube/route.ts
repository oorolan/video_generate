import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveRequestBaseUrl, resolveYouTubeRedirectUri } from "@/lib/oauthRedirect";
import { getUserResolvedKeys } from "@/lib/userApiKeys";

export async function GET(req: Request) {
  const baseUrl = resolveRequestBaseUrl(req);
  const reqUrl = new URL(req.url);
  const returnTo = reqUrl.searchParams.get("returnTo") === "/settings" ? "/settings" : "/social";
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", baseUrl));

  const userKeys = await getUserResolvedKeys(supabase, user.id);
  const clientId = userKeys.googleClientId;
  const clientSecret = userKeys.googleClientSecret;
  const redirectUri = resolveYouTubeRedirectUri(baseUrl, userKeys.googleRedirectUri);

  if (!clientId || !clientSecret) {
    const errMsg = userKeys.googleSecretMismatch
      ? "Tu Google Client Secret guardado fue cifrado con otra TOKEN_ENCRYPTION_KEY de una instalación anterior. Pega de nuevo tu Google Client Secret y pulsa Guardar cambios para activarlo en esta app."
      : "Configura tu Google Client ID y Client Secret y guarda antes de conectar YouTube";
    return NextResponse.redirect(
      new URL(`/settings?error=${encodeURIComponent(errMsg)}`, baseUrl),
    );
  }

  // CSRF state bound to authenticated user
  const nonce = randomBytes(24).toString("base64url");
  const statePayload = `${user.id}.${nonce}`;

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set(
    "scope",
    "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
  );
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", statePayload);

  const response = NextResponse.redirect(url);
  const cookieOpts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: baseUrl.startsWith("https://"),
    maxAge: 600,
    path: "/",
  };
  response.cookies.set("vf_yt_oauth_state", statePayload, cookieOpts);
  response.cookies.set("vf_yt_oauth_return", returnTo, cookieOpts);
  return response;
}
