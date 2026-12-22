import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  allowSharedServerApiKeys,
  fetchUserApiKeysRow,
  isMissingTableError,
  maskApiKey,
  safeDecrypt,
  safeEncrypt,
} from "@/lib/userApiKeys";

const UpdateUserApiKeysSchema = z.object({
  geminiApiKey: z.string().max(400).optional(),
  clearGeminiApiKey: z.boolean().optional(),
  geminiModel: z.string().max(120).optional(),
  geminiImageModel: z.string().max(120).optional(),
  openaiApiKey: z.string().max(400).optional(),
  clearOpenaiApiKey: z.boolean().optional(),
  elevenlabsApiKey: z.string().max(400).optional(),
  clearElevenlabsApiKey: z.boolean().optional(),
  pexelsApiKey: z.string().max(400).optional(),
  clearPexelsApiKey: z.boolean().optional(),
  pixabayApiKey: z.string().max(400).optional(),
  clearPixabayApiKey: z.boolean().optional(),
  googleClientId: z.string().max(300).optional(),
  googleClientSecret: z.string().max(400).optional(),
  clearGoogleClientSecret: z.boolean().optional(),
  googleRedirectUri: z.string().max(500).optional(),
  youtubeChannelHandle: z.string().max(120).optional(),
});

function buildPublicStatus(row: Awaited<ReturnType<typeof fetchUserApiKeysRow>>["row"]) {
  const allowShared = allowSharedServerApiKeys();
  const geminiPlain = safeDecrypt(row?.encrypted_gemini_api_key);
  const openaiPlain = safeDecrypt(row?.encrypted_openai_api_key);
  const elevenPlain = safeDecrypt(row?.encrypted_elevenlabs_api_key);
  const pexelsPlain = safeDecrypt(row?.encrypted_pexels_api_key);
  const pixabayPlain = safeDecrypt(row?.encrypted_pixabay_api_key);
  const googleSecretPlain = safeDecrypt(row?.encrypted_google_client_secret);

  return {
    secrets: {
      geminiApiKey: {
        configured: Boolean(geminiPlain),
        hint: maskApiKey(geminiPlain),
        needsReentry: Boolean(row?.encrypted_gemini_api_key && !geminiPlain),
        serverFallback: allowShared && Boolean(process.env.GEMINI_API_KEY?.trim()),
      },
      openaiApiKey: {
        configured: Boolean(openaiPlain),
        hint: maskApiKey(openaiPlain),
        needsReentry: Boolean(row?.encrypted_openai_api_key && !openaiPlain),
        serverFallback: allowShared && Boolean(process.env.OPENAI_API_KEY?.trim()),
      },
      elevenlabsApiKey: {
        configured: Boolean(elevenPlain),
        hint: maskApiKey(elevenPlain),
        needsReentry: Boolean(row?.encrypted_elevenlabs_api_key && !elevenPlain),
        serverFallback: allowShared && Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
      },
      pexelsApiKey: {
        configured: Boolean(pexelsPlain),
        hint: maskApiKey(pexelsPlain),
        needsReentry: Boolean(row?.encrypted_pexels_api_key && !pexelsPlain),
        serverFallback: allowShared && Boolean(process.env.PEXELS_API_KEY?.trim()),
      },
      pixabayApiKey: {
        configured: Boolean(pixabayPlain),
        hint: maskApiKey(pixabayPlain),
        needsReentry: Boolean(row?.encrypted_pixabay_api_key && !pixabayPlain),
        serverFallback: allowShared && Boolean(process.env.PIXABAY_API_KEY?.trim()),
      },
      googleClientSecret: {
        configured: Boolean(googleSecretPlain),
        hint: maskApiKey(googleSecretPlain),
        needsReentry: Boolean(row?.encrypted_google_client_secret && !googleSecretPlain),
        serverFallback: allowShared && Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim()),
      },
    },
    ids: {
      geminiModel: row?.gemini_model || "",
      geminiImageModel: row?.gemini_image_model || "",
      googleClientId: row?.google_client_id || "",
      googleRedirectUri: row?.google_redirect_uri || "",
      youtubeChannelHandle: row?.youtube_channel_handle || "",
      serverHasGoogleClientId: allowShared && Boolean(process.env.GOOGLE_CLIENT_ID?.trim()),
    },
    updatedAt: row?.updated_at || null,
  };
}

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  try {
    const { row, tableMissing } = await fetchUserApiKeysRow(supabase, user.id);
    if (!tableMissing && !row) {
      // Auto-provision user_api_keys record on first login/signup
      await supabase
        .from("user_api_keys")
        .upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true });
    }
    return NextResponse.json({
      migrationRequired: tableMissing,
      ...buildPublicStatus(row),
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const rawBody = await req.json().catch(() => ({}));
  const parsed = UpdateUserApiKeysSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Datos de configuración inválidos" }, { status: 400 });
  }

  const input = parsed.data;
  const { row: existing, tableMissing } = await fetchUserApiKeysRow(supabase, user.id);
  if (tableMissing) {
    return NextResponse.json(
      {
        error:
          "Falta ejecutar la migración supabase/migrations/0002_user_api_keys.sql en el SQL Editor de Supabase.",
      },
      { status: 409 },
    );
  }

  function nextEncryptedSecret(
    newVal: string | undefined,
    clearFlag: boolean | undefined,
    prevEncrypted: string | null | undefined,
  ): string | null {
    if (clearFlag) return null;
    if (newVal !== undefined && newVal.trim().length > 0) {
      return safeEncrypt(newVal);
    }
    return prevEncrypted ?? null;
  }

  const payload = {
    user_id: user.id,
    encrypted_gemini_api_key: nextEncryptedSecret(
      input.geminiApiKey,
      input.clearGeminiApiKey,
      existing?.encrypted_gemini_api_key,
    ),
    encrypted_openai_api_key: nextEncryptedSecret(
      input.openaiApiKey,
      input.clearOpenaiApiKey,
      existing?.encrypted_openai_api_key,
    ),
    encrypted_elevenlabs_api_key: nextEncryptedSecret(
      input.elevenlabsApiKey,
      input.clearElevenlabsApiKey,
      existing?.encrypted_elevenlabs_api_key,
    ),
    encrypted_pexels_api_key: nextEncryptedSecret(
      input.pexelsApiKey,
      input.clearPexelsApiKey,
      existing?.encrypted_pexels_api_key,
    ),
    encrypted_pixabay_api_key: nextEncryptedSecret(
      input.pixabayApiKey,
      input.clearPixabayApiKey,
      existing?.encrypted_pixabay_api_key,
    ),
    encrypted_google_client_secret: nextEncryptedSecret(
      input.googleClientSecret,
      input.clearGoogleClientSecret,
      existing?.encrypted_google_client_secret,
    ),
    gemini_model:
      input.geminiModel !== undefined
        ? input.geminiModel.trim() || null
        : existing?.gemini_model ?? null,
    gemini_image_model:
      input.geminiImageModel !== undefined
        ? input.geminiImageModel.trim() || null
        : existing?.gemini_image_model ?? null,
    google_client_id:
      input.googleClientId !== undefined
        ? input.googleClientId.trim() || null
        : existing?.google_client_id ?? null,
    google_redirect_uri:
      input.googleRedirectUri !== undefined
        ? input.googleRedirectUri.trim() || null
        : existing?.google_redirect_uri ?? null,
    youtube_channel_handle:
      input.youtubeChannelHandle !== undefined
        ? input.youtubeChannelHandle.trim() || null
        : existing?.youtube_channel_handle ?? null,
  };

  const { data: saved, error } = await supabase
    .from("user_api_keys")
    .upsert(payload, { onConflict: "user_id" })
    .select("*")
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json(
        {
          error:
            "Falta ejecutar supabase/migrations/0002_user_api_keys.sql en el SQL Editor de Supabase.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    migrationRequired: false,
    ...buildPublicStatus(saved),
  });
}
