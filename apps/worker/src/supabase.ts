import { readFile } from "node:fs/promises";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { StageName, StageStatus } from "@video-gen/shared";
import { workerEnv } from "./env.js";

let _client: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  if (!_client) {
    _client = createClient(workerEnv.supabaseUrl, workerEnv.supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return _client;
}

export interface JobRow {
  id: string;
  user_id: string;
  project_id: string | null;
  batch_id: string | null;
  job_type: string;
  payload: Record<string, unknown>;
  status: string;
  progress: number;
  attempts: number;
  max_attempts: number;
}

export async function claimNextJob(workerId: string): Promise<JobRow | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc("claim_next_job", { p_worker_id: workerId });
  if (error) {
    throw new Error(`claim_next_job failed: ${error.message}`);
  }
  if (!Array.isArray(data) || data.length === 0) return null;
  return data[0] as JobRow;
}

export async function logJob(
  jobId: string,
  progress: number,
  message: string,
  level: "info" | "warn" | "error" = "info",
): Promise<void> {
  const supabase = getSupabaseAdmin();
  await supabase.rpc("append_job_log", {
    p_job_id: jobId,
    p_progress: progress,
    p_message: message,
    p_level: level,
  });
}

export async function completeJob(jobId: string, message = "Completado"): Promise<void> {
  const supabase = getSupabaseAdmin();
  await logJob(jobId, 100, message, "info");
  await supabase
    .from("jobs")
    .update({ status: "completed", progress: 100, completed_at: new Date().toISOString() })
    .eq("id", jobId);
}

export function computeRetryBackoffMs(attempt: number): number {
  const safeAttempt = Math.max(1, attempt);
  return Math.min(180_000, 15_000 * 2 ** (safeAttempt - 1));
}

export class JobCancelledError extends Error {
  constructor(jobId: string) {
    super(`Job ${jobId} cancelado por el usuario`);
    this.name = "JobCancelledError";
  }
}

export async function isJobCancelled(jobId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase.from("jobs").select("status").eq("id", jobId).maybeSingle();
  return data?.status === "cancelled";
}

export async function throwIfJobCancelled(jobId: string): Promise<void> {
  if (await isJobCancelled(jobId)) {
    throw new JobCancelledError(jobId);
  }
}

export async function failOrRetryJob(job: JobRow, errMessage: string): Promise<"retried" | "failed"> {
  const supabase = getSupabaseAdmin();
  if (job.attempts < job.max_attempts) {
    const backoffMs = computeRetryBackoffMs(job.attempts);
    const runAfter = new Date(Date.now() + backoffMs).toISOString();
    await logJob(
      job.id,
      Math.max(0, job.progress),
      `Reintento programado (${job.attempts}/${job.max_attempts}) en ${Math.round(backoffMs / 1000)}s: ${errMessage}`,
      "warn",
    );
    await supabase
      .from("jobs")
      .update({
        status: "queued",
        locked_by: null,
        locked_at: null,
        run_after: runAfter,
        error_message: errMessage,
      })
      .eq("id", job.id);
    return "retried";
  }

  await logJob(job.id, 0, errMessage, "error");
  await supabase
    .from("jobs")
    .update({
      status: "failed",
      locked_by: null,
      locked_at: null,
      completed_at: new Date().toISOString(),
      error_message: errMessage,
    })
    .eq("id", job.id);
  return "failed";
}

export async function requeueStaleJobs(staleMinutes = 15): Promise<number> {
  const supabase = getSupabaseAdmin();
  const cutoff = new Date(Date.now() - staleMinutes * 60_000).toISOString();
  const { data } = await supabase
    .from("jobs")
    .update({
      status: "queued",
      locked_by: null,
      locked_at: null,
      error_message: "Recuperado por timeout de worker previo",
    })
    .eq("status", "running")
    .lt("locked_at", cutoff)
    .select("id");
  return data?.length ?? 0;
}

export async function touchJobLock(jobId: string, workerId: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  await supabase
    .from("jobs")
    .update({ locked_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("status", "running")
    .eq("locked_by", workerId);
}

export async function upsertStage(params: {
  projectId: string;
  userId: string;
  stageName: StageName;
  status: StageStatus;
  agentName?: string;
  output?: Record<string, unknown>;
  errorMessage?: string | null;
  incrementVersion?: boolean;
}): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { data: existing } = await supabase
    .from("project_stages")
    .select("id, version")
    .eq("project_id", params.projectId)
    .eq("stage_name", params.stageName)
    .maybeSingle();

  const nextVersion =
    existing && params.incrementVersion ? Number(existing.version || 1) + 1 : existing?.version ?? 1;

  const now = new Date().toISOString();
  await supabase.from("project_stages").upsert(
    {
      project_id: params.projectId,
      user_id: params.userId,
      stage_name: params.stageName,
      version: nextVersion,
      status: params.status,
      agent_name: params.agentName ?? null,
      output: params.output ?? {},
      error_message: params.errorMessage ?? null,
      started_at: params.status === "running" ? now : undefined,
      completed_at: params.status === "completed" ? now : undefined,
    },
    { onConflict: "project_id,stage_name" },
  );
}

export async function uploadRenderAsset(params: {
  userId: string;
  projectId: string;
  filename: string;
  filePathOrBuffer: string | Buffer;
  contentType: string;
}): Promise<{ storagePath: string; publicUrl: string }> {
  const supabase = getSupabaseAdmin();
  const storagePath = `${params.userId}/${params.projectId}/${Date.now()}-${params.filename}`;
  const body =
    typeof params.filePathOrBuffer === "string"
      ? await readFile(params.filePathOrBuffer)
      : params.filePathOrBuffer;

  const { error } = await supabase.storage.from("renders").upload(storagePath, body, {
    contentType: params.contentType,
    upsert: true,
  });

  if (error) {
    throw new Error(`Storage upload failed (${storagePath}): ${error.message}`);
  }

  const { data } = supabase.storage.from("renders").getPublicUrl(storagePath);
  return { storagePath, publicUrl: data.publicUrl };
}
