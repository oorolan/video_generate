# Semantic Intent Classification, YouTube Context Extraction & Multi-User Google OAuth 2.0

> Compiled during `/research` against Google AI for Developers (`@google/genai`), YouTube Data API v3, OWASP SSRF Prevention, and Google Identity OAuth 2.0 documentation.

## 1. Gemini API Structured Outputs & Semantic Intent Classification (`@google/genai`)
- `ai.models.generateContent` supports `responseMimeType: "application/json"` with `responseSchema` (using `Type.OBJECT`, `Type.ARRAY`, `Type.STRING`, `Type.INTEGER`, `Type.NUMBER`, `Type.BOOLEAN`, `enum`, and `propertyOrdering`) for deterministic JSON generation (`node_modules/@google/genai/dist/genai.d.ts`, [Structured Outputs](https://ai.google.dev/gemini-api/docs/structured-output)).
- Keep `responseSchema` shallow and concise, validate parsed output with Zod at the boundary, and use low temperature (`0.1`) for intent classification (`single_topic`, `batch_topics`, `provided_script`, `reference_url`).

## 2. YouTube Context Extraction & SSRF-Safe URL Handling
- **YouTube ID Parsing:** Parse strictly with `new URL()`, allowlisting YouTube hostnames (`youtube.com`, `youtu.be`, etc.) and extracting the 11-char video ID from `watch?v=`, `youtu.be/`, or `/shorts/`.
- **YouTube Data API v3 (`videos.list`):** `GET https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,topicDetails&id={ID}` costs **1 quota unit** (vs 100 for `search.list`) ([YouTube Data API v3 `videos.list`](https://developers.google.com/youtube/v3/docs/videos/list)).
- **Unauthenticated Fallback (`oEmbed`):** `https://www.youtube.com/oembed?url=...&format=json` requires no key/OAuth and returns `title`, `author_name`, and `thumbnail_url`.
- **SSRF Prevention (OWASP):** Validate `https:`/`http:` schemes, block localhost/RFC 1918/CGNAT/link-local/cloud metadata (`169.254.169.254`) via `dns.lookup(..., { all: true })` before connecting, use `redirect: "manual"`, cap response size/timeouts (`5s–8s`), and construct YouTube API URLs from hardcoded templates ([OWASP SSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)).

## 3. Multi-User Google OAuth 2.0 Security
- **CSRF `state`:** Generate a cryptographic random `state` bound to the authenticated user's `HttpOnly`, `SameSite=Lax` cookie, verify with `timingSafeEqual` on callback, and handle `?error=` params ([Google OAuth 2.0 Web Server](https://developers.google.com/identity/protocols/oauth2/web-server)).
- **Refresh Token Preservation & Rotation:** Request `access_type=offline` and `prompt=consent`; **never overwrite** an existing stored `refresh_token` with `null` if Google omits it on re-consent.
- **Handling `invalid_grant` & App Publishing Status:** Mark accounts `is_active: false` with `needsReauth` metadata on refresh errors so users see a clear reconnect prompt. Note that in Google Auth Platform *Testing* mode, refresh tokens expire every 7 days and only up to 100 test users are permitted; switching to *In production* removes the 7-day cap, while full public verification + YouTube API audit is required to lift the unverified warning and forced-private upload restriction ([Google OAuth Verification](https://support.google.com/cloud/answer/10311615)).
