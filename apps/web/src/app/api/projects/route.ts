import { NextResponse } from "next/server";
import { CreateProjectInputSchema } from "@video-gen/shared";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { extractReferenceContextFromPrompt } from "@/lib/urlContext";
import { getUserResolvedKeys } from "@/lib/userApiKeys";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const [{ data: projects, error }, { data: jobs }, { data: publishJobs }, { data: ytAcc }, { data: prefsRow }, userKeys] =
    await Promise.all([
      supabase
        .from("projects")
        .select(
          "id, title, topic, template_id, status, current_stage, publish_mode, target_platforms, thumbnail_url, final_video_url, duration_seconds, error_message, created_at",
        )
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("jobs")
        .select("id, project_id, job_type, status, progress, progress_message, error_message, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(150),
      supabase
        .from("publish_jobs")
        .select("id, project_id, platform, status, dry_run, external_post_url, scheduled_for, response_payload, created_at")
        .eq("user_id", user.id)
        .eq("platform", "youtube")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("social_accounts")
        .select("id, account_name")
        .eq("user_id", user.id)
        .eq("platform", "youtube")
        .eq("is_active", true)
        .limit(1)
        .maybeSingle(),
      supabase
        .from("user_preferences")
        .select("dry_run_publish")
        .eq("user_id", user.id)
        .maybeSingle(),
      getUserResolvedKeys(supabase, user.id),
    ]);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const latestJobByProject = new Map<
    string,
    {
      id: string;
      job_type: string;
      status: string;
      progress: number;
      progress_message: string | null;
      error_message: string | null;
    }
  >();
  for (const job of jobs ?? []) {
    if (job.project_id && !latestJobByProject.has(job.project_id)) {
      latestJobByProject.set(job.project_id, job);
    }
  }

  const publishByProject = new Map<
    string,
    {
      id: string;
      status: string;
      dry_run: boolean;
      external_post_url: string | null;
      scheduled_for: string | null;
      privacy_status: string | null;
    }
  >();
  for (const pj of publishJobs ?? []) {
    if (pj.project_id && !publishByProject.has(pj.project_id)) {
      const payload = (pj.response_payload as { privacyStatus?: string } | null) ?? null;
      publishByProject.set(pj.project_id, {
        id: pj.id,
        status: pj.status,
        dry_run: pj.dry_run,
        external_post_url: pj.external_post_url,
        scheduled_for: pj.scheduled_for,
        privacy_status: payload?.privacyStatus ?? null,
      });
    }
  }

  const enriched = (projects ?? []).map((p) => ({
    ...p,
    latestJob: latestJobByProject.get(p.id) ?? null,
    youtubePublish: publishByProject.get(p.id) ?? null,
  }));

  return NextResponse.json({
    projects: enriched,
    hasActiveYoutube: Boolean(ytAcc),
    hasGeminiKey: Boolean(userKeys.geminiApiKey),
    youtubeAccountName: ytAcc?.account_name ?? null,
    dryRunPublish: prefsRow?.dry_run_publish ?? true,
  });
}

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await req.json();
  const parsed = CreateProjectInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const input = parsed.data;
  let mergedConfig: Record<string, unknown> = { ...(input.config ?? {}) };
  if (!mergedConfig.referenceContext && /https?:\/\//i.test(input.userInstruction)) {
    const extracted = await extractReferenceContextFromPrompt(input.userInstruction, user.id).catch(
      () => ({ urls: [], referenceContext: "" }),
    );
    if (extracted.referenceContext) {
      mergedConfig = {
        ...mergedConfig,
        referenceContext: extracted.referenceContext,
      };
    }
  }

  const { data: project, error: insertErr } = await supabase
    .from("projects")
    .insert({
      user_id: user.id,
      title: input.topic.slice(0, 100),
      topic: input.topic,
      user_instruction: input.userInstruction,
      template_id: input.templateId,
      publish_mode: input.publishMode,
      scheduled_for: input.scheduledFor ?? null,
      target_platforms: input.targetPlatforms,
      config: mergedConfig,
      status: "draft",
      current_stage: "research",
    })
    .select("*")
    .single();

  if (insertErr || !project) {
    return NextResponse.json({ error: insertErr?.message || "Error creando proyecto" }, { status: 500 });
  }

  const { data: job, error: jobErr } = await supabase
    .from("jobs")
    .insert({
      user_id: user.id,
      project_id: project.id,
      job_type: "run_full_pipeline",
      payload: {},
      status: "queued",
    })
    .select("id")
    .single();

  if (jobErr) {
    return NextResponse.json({ error: jobErr.message }, { status: 500 });
  }

  return NextResponse.json({ project, jobId: job.id }, { status: 201 });
}
