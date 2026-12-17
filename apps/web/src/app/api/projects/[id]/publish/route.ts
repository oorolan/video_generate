import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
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
    publishJobId?: string;
    scheduledFor?: string | null;
    dryRun?: boolean;
    privacyStatus?: "private" | "unlisted" | "public";
    title?: string;
    caption?: string;
    hashtags?: string[];
  };

  if (body.publishJobId) {
    const updatePatch: Record<string, unknown> = {};
    if (typeof body.dryRun === "boolean") updatePatch.dry_run = body.dryRun;
    if (body.title !== undefined) updatePatch.title = body.title;
    if (body.caption !== undefined) updatePatch.caption = body.caption;
    if (body.hashtags !== undefined) updatePatch.hashtags = body.hashtags;
    if (body.privacyStatus) {
      updatePatch.response_payload = { privacyStatus: body.privacyStatus };
    }

    if (body.scheduledFor) {
      updatePatch.status = "scheduled";
      updatePatch.scheduled_for = body.scheduledFor;
      const { error } = await supabase
        .from("publish_jobs")
        .update(updatePatch)
        .eq("id", body.publishJobId)
        .eq("user_id", user.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ scheduled: true });
    }

    updatePatch.status = "pending";
    updatePatch.scheduled_for = null;
    await supabase
      .from("publish_jobs")
      .update(updatePatch)
      .eq("id", body.publishJobId)
      .eq("user_id", user.id);
  }

  await supabase
    .from("projects")
    .update({ status: "approved" })
    .eq("id", id)
    .eq("user_id", user.id);

  const { data: job, error } = await supabase
    .from("jobs")
    .insert({
      user_id: user.id,
      project_id: id,
      job_type: "publish_social",
      payload: {
        publishJobId: body.publishJobId || null,
        privacyStatus: body.privacyStatus || "private",
      },
      status: "queued",
    })
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ job }, { status: 201 });
}
