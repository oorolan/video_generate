import { NextResponse } from "next/server";
import { CreateBatchInputSchema } from "@video-gen/shared";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { data, error } = await supabase
    .from("project_batches")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ batches: data ?? [] });
}

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await req.json();
  const parsed = CreateBatchInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const hasApprovedIdeas = Array.isArray(input.ideas) && input.ideas.length >= 2;

  const { data: batch, error: batchErr } = await supabase
    .from("project_batches")
    .insert({
      user_id: user.id,
      prompt: input.prompt,
      requested_count: hasApprovedIdeas ? input.ideas!.length : input.count,
      enable_research: input.enableResearch,
      status: hasApprovedIdeas ? "dispatched" : "queued",
    })
    .select("*")
    .single();

  if (batchErr || !batch) {
    return NextResponse.json({ error: batchErr?.message || "Error creando lote" }, { status: 500 });
  }

  if (hasApprovedIdeas) {
    for (const idea of input.ideas!) {
      const { data: proj } = await supabase
        .from("projects")
        .insert({
          user_id: user.id,
          batch_id: batch.id,
          title: idea.title,
          topic: idea.topic,
          user_instruction: idea.instruction,
          template_id: input.templateId,
          publish_mode: input.publishMode,
          target_platforms: input.targetPlatforms,
          config: {
            ...(input.config ?? {}),
            hashtags: idea.hashtags.length > 0 ? idea.hashtags : (input.config?.hashtags ?? []),
          },
          status: "draft",
          current_stage: "research",
        })
        .select("id")
        .single();

      if (proj?.id) {
        await supabase.from("jobs").insert({
          user_id: user.id,
          project_id: proj.id,
          batch_id: batch.id,
          job_type: "run_full_pipeline",
          payload: {},
          status: "queued",
        });
      }
    }

    return NextResponse.json({ batch, dispatchedCount: input.ideas!.length }, { status: 201 });
  }

  const { data: job, error: jobErr } = await supabase
    .from("jobs")
    .insert({
      user_id: user.id,
      batch_id: batch.id,
      job_type: "run_batch_ideation",
      payload: {
        templateId: input.templateId,
        publishMode: input.publishMode,
        targetPlatforms: input.targetPlatforms,
        config: input.config ?? {},
      },
      status: "queued",
    })
    .select("id")
    .single();

  if (jobErr) return NextResponse.json({ error: jobErr.message }, { status: 500 });
  return NextResponse.json({ batch, jobId: job.id }, { status: 201 });
}
