import { NextResponse } from "next/server";
import { StageNameSchema, getDownstreamStages } from "@video-gen/shared";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; stage: string }> },
) {
  const { id, stage } = await context.params;
  const parsedStage = StageNameSchema.safeParse(stage);
  if (!parsedStage.success) {
    return NextResponse.json({ error: "Etapa inválida" }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { data: ownedProject } = await supabase
    .from("projects")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!ownedProject) {
    return NextResponse.json({ error: "Proyecto no encontrado" }, { status: 404 });
  }

  const body = (await req.json()) as { userEdits: Record<string, unknown> };

  const { data, error } = await supabase
    .from("project_stages")
    .upsert(
      {
        project_id: id,
        user_id: user.id,
        stage_name: parsedStage.data,
        user_edits: body.userEdits,
        status: "completed",
      },
      { onConflict: "project_id,stage_name" },
    )
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const downstream = getDownstreamStages(parsedStage.data);
  if (downstream.length > 0) {
    await supabase
      .from("project_stages")
      .update({ status: "needs_review" })
      .eq("project_id", id)
      .eq("user_id", user.id)
      .in("stage_name", downstream);
  }

  return NextResponse.json({ stage: data });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; stage: string }> },
) {
  const { id, stage } = await context.params;
  const parsedStage = StageNameSchema.safeParse(stage);
  if (!parsedStage.success) {
    return NextResponse.json({ error: "Etapa inválida" }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { data: ownedProject } = await supabase
    .from("projects")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!ownedProject) {
    return NextResponse.json({ error: "Proyecto no encontrado" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    feedbackPrompt?: string;
    sceneId?: string;
  };

  if (body.feedbackPrompt) {
    await supabase
      .from("project_stages")
      .update({ feedback_prompt: body.feedbackPrompt })
      .eq("project_id", id)
      .eq("user_id", user.id)
      .eq("stage_name", parsedStage.data);
  }

  const { data: job, error } = await supabase
    .from("jobs")
    .insert({
      user_id: user.id,
      project_id: id,
      job_type: "regenerate_stage",
      payload: {
        stageName: parsedStage.data,
        sceneId: body.sceneId || null,
        feedbackPrompt: body.feedbackPrompt || null,
      },
      status: "queued",
    })
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ job }, { status: 201 });
}
