import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveRequestBaseUrl, resolveYouTubeRedirectUri } from "@/lib/oauthRedirect";
import { getUserResolvedKeys } from "@/lib/userApiKeys";

export async function GET(req: Request) {
  const baseUrl = resolveRequestBaseUrl(req);
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", baseUrl));

  const userKeys = await getUserResolvedKeys(supabase, user.id);
  const clientId = userKeys.googleClientId;
  const redirectUri = resolveYouTubeRedirectUri(baseUrl, userKeys.googleRedirectUri);

  if (!clientId) {
    return NextResponse.redirect(
      new URL(
        "/settings?error=Falta+Google+Client+ID.+Configúralo+en+Configuración+o+en+.env.local",
        baseUrl,
      ),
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
  response.cookies.set("vf_yt_oauth_state", statePayload, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 600,
    path: "/",
  });
  return response;
}
