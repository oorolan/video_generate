import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const [{ data: project, error }, { data: stages }, { data: publishJobs }, { data: jobs }] =
    await Promise.all([
      supabase.from("projects").select("*").eq("id", id).single(),
      supabase.from("project_stages").select("*").eq("project_id", id),
      supabase.from("publish_jobs").select("*").eq("project_id", id),
      supabase
        .from("jobs")
        .select("*")
        .eq("project_id", id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

  if (error || !project) {
    return NextResponse.json({ error: "Proyecto no encontrado" }, { status: 404 });
  }

  return NextResponse.json({
    project,
    stages: stages ?? [],
    publishJobs: publishJobs ?? [],
    jobs: jobs ?? [],
  });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = (await req.json()) as Record<string, unknown>;
  const allowed: Record<string, unknown> = {};
  for (const key of ["title", "template_id", "publish_mode", "scheduled_for", "target_platforms", "config"]) {
    if (key in body) allowed[key] = body[key];
  }

  const { data, error } = await supabase
    .from("projects")
    .update(allowed)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ project: data });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { data: cancelledJobs } = await supabase
    .from("jobs")
    .update({
      status: "cancelled",
      locked_by: null,
      locked_at: null,
      completed_at: new Date().toISOString(),
      error_message: "Cancelado y eliminado por el usuario",
    })
    .eq("user_id", user.id)
    .eq("project_id", id)
    .in("status", ["queued", "running"])
    .select("id");

  await supabase
    .from("projects")
    .update({
      status: "cancelled",
      error_message: "Cancelado y eliminado por el usuario",
    })
    .eq("user_id", user.id)
    .eq("id", id);

  if ((cancelledJobs?.length ?? 0) > 0) {
    await new Promise((r) => setTimeout(r, 450));
  }

  const { error } = await supabase
    .from("projects")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, id, cancelledJobs: cancelledJobs?.length ?? 0 });
}
