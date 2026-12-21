import { assertWorkerEnv, isUserSessionWorkerMode, workerEnv } from "./env.js";
import { processWorkerJob } from "./orchestrator.js";
import {
  JobCancelledError,
  claimNextJob,
  completeJob,
  ensureWorkerSessionReady,
  failOrRetryJob,
  getActiveWorkerUserId,
  getSupabaseAdmin,
  requeueStaleJobs,
  touchJobLock,
} from "./supabase.js";

let isShuttingDown = false;

async function checkDueScheduledPublishes(): Promise<void> {
  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("publish_jobs")
    .select("id, user_id, project_id")
    .eq("status", "scheduled")
    .lte("scheduled_for", new Date().toISOString())
    .limit(10);

  const scopedUserId = getActiveWorkerUserId();
  if (scopedUserId) {
    query = query.eq("user_id", scopedUserId);
  }

  const { data: dueRows } = await query;

  for (const row of dueRows ?? []) {
    await supabase
      .from("publish_jobs")
      .update({ status: "pending" })
      .eq("id", row.id)
      .eq("status", "scheduled");

    await supabase.from("jobs").insert({
      user_id: row.user_id,
      project_id: row.project_id,
      job_type: "publish_social",
      payload: { publishJobId: row.id },
      status: "queued",
    });
  }
}

async function runLoop(): Promise<void> {
  assertWorkerEnv();
  console.log(`[worker] Iniciado (${workerEnv.workerId}) esperando jobs en Supabase...`);

  let lastScheduleCheck = 0;
  let lastStaleCheck = 0;
  let loggedWaitingSession = false;

  while (!isShuttingDown) {
    try {
      if (isUserSessionWorkerMode()) {
        const ready = await ensureWorkerSessionReady();
        if (!ready) {
          if (!loggedWaitingSession) {
            console.log("[worker] Esperando que un usuario inicie sesión en la app...");
            loggedWaitingSession = true;
          }
          await new Promise((r) => setTimeout(r, workerEnv.pollIntervalMs));
          continue;
        }
        if (loggedWaitingSession) {
          console.log(`[worker] Sesión activa (${getActiveWorkerUserId()}); reanudando cola privada.`);
          loggedWaitingSession = false;
        }
      }

      const now = Date.now();
      if (now - lastScheduleCheck > 30_000) {
        lastScheduleCheck = now;
        await checkDueScheduledPublishes();
      }
      if (now - lastStaleCheck > 60_000) {
        lastStaleCheck = now;
        const recovered = await requeueStaleJobs(15);
        if (recovered > 0) {
          console.warn(`[worker] Recuperados ${recovered} jobs bloqueados.`);
        }
      }

      const job = await claimNextJob(workerEnv.workerId);
      if (!job) {
        await new Promise((r) => setTimeout(r, workerEnv.pollIntervalMs));
        continue;
      }

      console.log(`[worker] Ejecutando job ${job.id} (${job.job_type}, intento ${job.attempts}/${job.max_attempts})`);
      const heartbeat = setInterval(() => {
        void touchJobLock(job.id, workerEnv.workerId).catch(() => undefined);
      }, 60_000);
      try {
        await processWorkerJob(job);
        await completeJob(job.id, `Job ${job.job_type} finalizado con éxito`);
        console.log(`[worker] Job ${job.id} completado`);
      } catch (err) {
        if (err instanceof JobCancelledError) {
          console.log(`[worker] Job ${job.id} cancelado por el usuario.`);
          continue;
        }
        const message = err instanceof Error ? err.message : String(err);
        const outcome = await failOrRetryJob(job, message);
        console.error(`[worker] Error en job ${job.id} (${outcome}):`, message);
      } finally {
        clearInterval(heartbeat);
      }
    } catch (loopErr) {
      console.error("[worker] Error en loop principal:", loopErr);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

process.on("SIGINT", () => {
  isShuttingDown = true;
});
process.on("SIGTERM", () => {
  isShuttingDown = true;
});
process.on("unhandledRejection", (reason) => {
  console.error("[worker] Unhandled promise rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[worker] Uncaught exception:", err);
});

runLoop().catch((err) => {
  console.error("[worker] Fatal startup error:", err);
  process.exit(1);
});
