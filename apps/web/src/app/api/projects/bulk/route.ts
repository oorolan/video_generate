import { NextResponse } from "next/server";
import { BulkProjectsActionSchema } from "@video-gen/shared";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const parsed = BulkProjectsActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Selecciona al menos un proyecto válido." },
      { status: 400 },
    );
  }

  const { action, projectIds, privacyStatus, scheduledFor } = parsed.data;

  const { data: ownedProjects, error: fetchErr } = await supabase
    .from("projects")
    .select("id, title, topic, status, final_video_url")
    .eq("user_id", user.id)
    .in("id", projectIds);

  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }
  const owned = ownedProjects ?? [];
  if (owned.length === 0) {
    return NextResponse.json({ error: "No se encontraron proyectos tuyos." }, { status: 404 });
  }
  const ownedIds = owned.map((p) => p.id);

  if (action === "delete") {
    const now = new Date().toISOString();
    const { data: cancelledJobs } = await supabase
      .from("jobs")
      .update({
        status: "cancelled",
        locked_by: null,
        locked_at: null,
        completed_at: now,
        error_message: "Cancelado y eliminado por el usuario",
      })
      .eq("user_id", user.id)
      .in("project_id", ownedIds)
      .in("status", ["queued", "running"])
      .select("id");

    await supabase
      .from("projects")
      .update({
        status: "cancelled",
        error_message: "Cancelado y eliminado por el usuario",
      })
      .eq("user_id", user.id)
      .in("id", ownedIds);

    if ((cancelledJobs?.length ?? 0) > 0) {
      await new Promise((r) => setTimeout(r, 450));
    }

    const { error: delErr } = await supabase
      .from("projects")
      .delete()
      .eq("user_id", user.id)
      .in("id", ownedIds);
    if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });
    return NextResponse.json({
      ok: true,
      count: ownedIds.length,
      cancelledJobs: cancelledJobs?.length ?? 0,
      action: "delete",
    });
  }

  if (action === "cancel") {
    const now = new Date().toISOString();
    await supabase
      .from("jobs")
      .update({
        status: "cancelled",
        locked_by: null,
        locked_at: null,
        completed_at: now,
        error_message: "Cancelado por el usuario",
      })
      .eq("user_id", user.id)
      .in("project_id", ownedIds)
      .in("status", ["queued", "running"]);

    const cancellableIds = owned
      .filter((p) => !["published", "awaiting_approval"].includes(p.status))
      .map((p) => p.id);
    if (cancellableIds.length > 0) {
      await supabase
        .from("projects")
        .update({
          status: "cancelled",
          error_message: "Cancelado por el usuario",
        })
        .eq("user_id", user.id)
        .in("id", cancellableIds);
    }
    return NextResponse.json({ ok: true, count: ownedIds.length, action: "cancel" });
  }

  // action === "publish"
  const readyProjects = owned.filter((p) => Boolean(p.final_video_url) && p.status !== "published");
  if (readyProjects.length === 0) {
    return NextResponse.json(
      { error: "Ninguno de los videos seleccionados está listo para publicar." },
      { status: 400 },
    );
  }

  const [{ data: activeYt }, { data: prefs }, { data: existingPublishes }] = await Promise.all([
    supabase
      .from("social_accounts")
      .select("id")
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
    supabase
      .from("publish_jobs")
      .select("id, project_id, title, caption, hashtags")
      .eq("user_id", user.id)
      .eq("platform", "youtube")
      .in(
        "project_id",
        readyProjects.map((p) => p.id),
      ),
  ]);

  const dryRun = activeYt ? false : prefs?.dry_run_publish ?? true;
  const pubMap = new Map((existingPublishes ?? []).map((pj) => [pj.project_id, pj]));
  const isScheduled = Boolean(scheduledFor);

  let queuedCount = 0;
  for (const proj of readyProjects) {
    const existing = pubMap.get(proj.id);
    let publishJobId = existing?.id;

    if (publishJobId) {
      await supabase
        .from("publish_jobs")
        .update({
          status: isScheduled ? "scheduled" : "pending",
          scheduled_for: scheduledFor || null,
          dry_run: dryRun,
          social_account_id: activeYt?.id ?? null,
          response_payload: { privacyStatus },
          error_message: null,
        })
        .eq("id", publishJobId)
        .eq("user_id", user.id);
    } else {
      const { data: inserted } = await supabase
        .from("publish_jobs")
        .insert({
          project_id: proj.id,
          user_id: user.id,
          social_account_id: activeYt?.id ?? null,
          platform: "youtube",
          status: isScheduled ? "scheduled" : "pending",
          dry_run: dryRun,
          title: proj.title.slice(0, 100),
          caption: proj.topic,
          hashtags: ["#Shorts"],
          scheduled_for: scheduledFor || null,
          response_payload: { privacyStatus },
        })
        .select("id")
        .single();
      publishJobId = inserted?.id;
    }

    await supabase
      .from("projects")
      .update({
        status: "approved",
        scheduled_for: scheduledFor || null,
      })
      .eq("id", proj.id)
      .eq("user_id", user.id);

    if (!isScheduled) {
      await supabase.from("jobs").insert({
        user_id: user.id,
        project_id: proj.id,
        job_type: "publish_social",
        payload: {
          publishJobId: publishJobId || null,
          privacyStatus,
        },
        status: "queued",
      });
    }
    queuedCount++;
  }

  return NextResponse.json({
    ok: true,
    action: "publish",
    count: queuedCount,
    scheduled: isScheduled,
    dryRun,
  });
}
