import { NextResponse } from "next/server";
import {
  PlatformSchema,
  PublishModeSchema,
  StudioPreferencesSchema,
  SubtitleStyleSchema,
  TemplateIdSchema,
  TtsProviderSchema,
  composeToneDescription,
  findCuratedVoice,
  resolveVisualPresetMapping,
} from "@video-gen/shared";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getUserResolvedKeys } from "@/lib/userApiKeys";

const PreferencesPutBodySchema = z.object({
  default_language: z.string().min(2).max(12).optional(),
  default_tone: z.string().min(2).max(200).optional(),
  default_niche: z.string().min(2).max(200).optional(),
  default_tts_provider: TtsProviderSchema.optional(),
  default_voice_id: z.string().min(1).max(120).optional(),
  default_template: TemplateIdSchema.optional(),
  default_pixel_intensity: z.number().int().min(0).max(16).optional(),
  default_subtitle_style: SubtitleStyleSchema.partial().optional(),
  default_platforms: z.array(PlatformSchema).min(1).optional(),
  default_publish_mode: PublishModeSchema.optional(),
  dry_run_publish: z.boolean().optional(),
  studio_settings: StudioPreferencesSchema.partial().optional(),
});

async function loadCapabilities(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, userId: string) {
  const [ytRes, keys] = await Promise.all([
    supabase
      .from("social_accounts")
      .select("id, account_name")
      .eq("user_id", userId)
      .eq("platform", "youtube")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle(),
    getUserResolvedKeys(supabase, userId),
  ]);

  return {
    hasActiveYoutube: Boolean(ytRes.data?.id),
    youtubeChannel: ytRes.data?.account_name || null,
    hasOpenAiKey: Boolean(keys.openaiApiKey),
    hasElevenLabsKey: Boolean(keys.elevenlabsApiKey),
    hasGeminiKey: Boolean(keys.geminiApiKey),
    hasStockKeys: Boolean(keys.pexelsApiKey || keys.pixabayApiKey),
  };
}

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const [{ data, error }, capabilities] = await Promise.all([
    supabase
      .from("user_preferences")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    loadCapabilities(supabase, user.id),
  ]);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (!data) {
    // Auto-provision user_preferences row if user was created outside trigger
    await supabase
      .from("user_preferences")
      .upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true });
  }

  const studioSettings = StudioPreferencesSchema.parse(data?.studio_settings ?? {});
  const subtitleStyle = SubtitleStyleSchema.parse({
    ...(data?.default_subtitle_style ?? {}),
    position: "top",
    wordsPerLine: 3,
    uppercase: false,
    backgroundColor: "rgba(4, 6, 12, 0.24)",
  });

  return NextResponse.json({
    preferences: {
      default_template:
        studioSettings.visualPreset === "hyperframes_editorial"
          ? "hyperframes_motion"
          : (data?.default_template ?? "animated_story"),
      default_language: data?.default_language ?? "es",
      default_tone:
        data?.default_tone ??
        composeToneDescription(studioSettings.primaryTone, studioSettings.secondaryTones),
      default_niche: data?.default_niche ?? "curiosidades y tecnologia",
      default_tts_provider: data?.default_tts_provider ?? "edge_tts",
      default_voice_id: data?.default_voice_id ?? "es-MX-DaliaNeural",
      default_subtitle_style: subtitleStyle,
      default_pixel_intensity: 0,
      default_platforms: data?.default_platforms ?? ["youtube"],
      default_publish_mode: data?.default_publish_mode ?? "review_first",
      dry_run_publish: data?.dry_run_publish ?? true,
      studio_settings: studioSettings,
    },
    capabilities,
  });
}

export async function PUT(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const rawBody = await req.json().catch(() => ({}));
  const parsed = PreferencesPutBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: `Preferencias inválidas: ${parsed.error.issues[0]?.message || "verifica los campos"}` },
      { status: 400 },
    );
  }

  const body = parsed.data;
  const studio = body.studio_settings
    ? StudioPreferencesSchema.parse(body.studio_settings)
    : undefined;
  const presetMap = studio ? resolveVisualPresetMapping(studio.visualPreset) : undefined;
  const subtitleStyle = SubtitleStyleSchema.parse({
    ...(body.default_subtitle_style ?? {}),
    position: "top",
    wordsPerLine: 3,
    uppercase: false,
    backgroundColor: "rgba(4, 6, 12, 0.24)",
  });

  const provider = body.default_tts_provider ?? "edge_tts";
  const resolvedVoice = body.default_voice_id
    ? findCuratedVoice(body.default_voice_id, provider).id
    : undefined;

  const capabilities = await loadCapabilities(supabase, user.id);

  let publishMode = body.default_publish_mode;
  if ((publishMode === "auto_publish" || publishMode === "scheduled") && !capabilities.hasActiveYoutube) {
    publishMode = "review_first";
  }

  const payload: Record<string, unknown> = {
    user_id: user.id,
    updated_at: new Date().toISOString(),
  };

  if (body.default_language !== undefined) payload.default_language = body.default_language;
  if (body.default_tone !== undefined) {
    payload.default_tone = body.default_tone;
  } else if (studio) {
    payload.default_tone = composeToneDescription(studio.primaryTone, studio.secondaryTones);
  }
  if (body.default_niche !== undefined) payload.default_niche = body.default_niche;
  if (body.default_tts_provider !== undefined) payload.default_tts_provider = body.default_tts_provider;
  if (resolvedVoice !== undefined) payload.default_voice_id = resolvedVoice;
  if (presetMap) {
    payload.default_template = presetMap.templateId;
    payload.default_pixel_intensity = 0;
  }
  payload.default_subtitle_style = subtitleStyle;
  if (body.default_platforms !== undefined) payload.default_platforms = body.default_platforms;
  if (publishMode !== undefined) payload.default_publish_mode = publishMode;
  if (body.dry_run_publish !== undefined) payload.dry_run_publish = body.dry_run_publish;
  if (studio !== undefined) payload.studio_settings = studio;

  let { data, error } = await supabase
    .from("user_preferences")
    .upsert(payload, { onConflict: "user_id" })
    .select("*")
    .single();

  let migrationRequired = false;
  if (error && error.message?.includes("studio_settings")) {
    // Fallback if migration 0003_preferences_studio_settings.sql hasn't been executed in Supabase yet
    migrationRequired = true;
    const legacyPayload = { ...payload };
    delete legacyPayload.studio_settings;
    const retry = await supabase
      .from("user_preferences")
      .upsert(legacyPayload, { onConflict: "user_id" })
      .select("*")
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (!data) {
    // Auto-provision user_preferences row if user was created outside trigger
    await supabase
      .from("user_preferences")
      .upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true });
  }

  return NextResponse.json({
    preferences: {
      ...data,
      studio_settings: StudioPreferencesSchema.parse(data?.studio_settings ?? studio ?? {}),
      default_subtitle_style: SubtitleStyleSchema.parse(data?.default_subtitle_style ?? subtitleStyle ?? {}),
    },
    capabilities,
    migrationRequired,
  });
}
