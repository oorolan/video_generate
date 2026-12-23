import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  buildLocalAssetUri,
  toBrowserLocalMediaUrl,
  type StageName,
  type StageStatus,
} from "@video-gen/shared";
import { resolveLocalMediaRoot } from "@video-gen/shared/localMediaNode";
import { isUserSessionWorkerMode, workerEnv } from "./env.js";

let _client: SupabaseClient | null = null;
let _userClient: SupabaseClient | null = null;
let _activeSessionSignature = "";
let _activeUserId: string | null = null;

interface WorkerSessionPayload {
  access_token?: string;
  refresh_token?: string;
  user_id?: string;
}

export function getActiveWorkerUserId(): string | null {
  return _activeUserId;
}

export async function ensureWorkerSessionReady(): Promise<boolean> {
  if (!isUserSessionWorkerMode()) return true;
  const sessionPath = workerEnv.workerSessionFile;
  if (!sessionPath || !existsSync(sessionPath)) {
    _userClient = null;
    _activeSessionSignature = "";
    _activeUserId = null;
    return false;
  }

  let raw = "";
  try {
    raw = readFileSync(sessionPath, "utf8").trim();
  } catch {
    return false;
  }
  if (!raw) {
    _userClient = null;
    _activeSessionSignature = "";
    _activeUserId = null;
    return false;
  }

  let parsed: WorkerSessionPayload | null = null;
  try {
    parsed = JSON.parse(raw) as WorkerSessionPayload;
  } catch {
    return false;
  }
  if (!parsed?.access_token || !parsed?.refresh_token) {
    _userClient = null;
    _activeSessionSignature = "";
    _activeUserId = null;
    return false;
  }

  const sig = `${parsed.user_id || ""}:${parsed.access_token.slice(-16)}`;
  if (_userClient && sig === _activeSessionSignature) {
    return true;
  }

  const client = createClient(workerEnv.supabaseUrl, workerEnv.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: true },
  });
  const { data, error } = await client.auth.setSession({
    access_token: parsed.access_token,
    refresh_token: parsed.refresh_token,
  });

  if (error || !data.session?.user) {
    _userClient = null;
    _activeSessionSignature = "";
    _activeUserId = null;
    return false;
  }

  _activeUserId = data.session.user.id;
  _activeSessionSignature = `${_activeUserId}:${data.session.access_token.slice(-16)}`;
  _userClient = client;

  client.auth.onAuthStateChange((_event, nextSession) => {
    if (!nextSession?.access_token || !nextSession?.refresh_token) return;
    _activeUserId = nextSession.user?.id ?? _activeUserId;
    _activeSessionSignature = `${_activeUserId || ""}:${nextSession.access_token.slice(-16)}`;
    try {
      writeFileSync(
        sessionPath,
        JSON.stringify({
          access_token: nextSession.access_token,
          refresh_token: nextSession.refresh_token,
          user_id: _activeUserId,
        }),
        "utf8",
      );
    } catch {
      // Ignore write error if closing
    }
  });

  return true;
}

export function getSupabaseAdmin(): SupabaseClient {
  if (isUserSessionWorkerMode()) {
    if (!_userClient) {
      throw new Error("Esperando inicio de sesión del usuario en Desktop.");
    }
    return _userClient;
  }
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
  const rpcName = isUserSessionWorkerMode() ? "claim_my_next_job" : "claim_next_job";
  const { data, error } = await supabase.rpc(rpcName, { p_worker_id: workerId });
  if (error) {
    throw new Error(`${rpcName} failed: ${error.message}`);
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
  const rpcName = isUserSessionWorkerMode() ? "append_my_job_log" : "append_job_log";
  await supabase.rpc(rpcName, {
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
  const { data, error } = await supabase
    .from("jobs")
    .select("status, project_id")
    .eq("id", jobId)
    .maybeSingle();
  if (error) return false;
  if (!data || data.status === "cancelled") return true;
  if (data.project_id) {
    const { data: proj, error: projErr } = await supabase
      .from("projects")
      .select("status")
      .eq("id", data.project_id)
      .maybeSingle();
    if (!projErr && (!proj || proj.status === "cancelled")) {
      return true;
    }
  }
  return false;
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
  if (isUserSessionWorkerMode()) {
    const { data, error } = await supabase.rpc("requeue_my_stale_jobs", {
      p_stale_minutes: staleMinutes,
    });
    if (error) return 0;
    return typeof data === "number" ? data : 0;
  }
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

export async function saveRenderAssetLocally(params: {
  userId: string;
  projectId: string;
  filename: string;
  srcPath: string;
}): Promise<{ localUri: string; browserUrl: string; storagePath: string }> {
  const safeName = params.filename.replace(/[^\w.\-()]+/g, "_");
  const relPosix = `${params.userId}/renders/${params.projectId}-${Date.now()}-${safeName}`;
  const destPath = path.join(resolveLocalMediaRoot(), ...relPosix.split("/"));
  await mkdir(path.dirname(destPath), { recursive: true });
  await copyFile(params.srcPath, destPath);
  const localUri = buildLocalAssetUri(relPosix);
  return {
    localUri,
    browserUrl: toBrowserLocalMediaUrl(localUri) || localUri,
    storagePath: localUri,
  };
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
  if (typeof params.filePathOrBuffer === "string") {
    const fileInfo = await stat(params.filePathOrBuffer);
    if (fileInfo.size > 40 * 1024 * 1024) {
      const local = await saveRenderAssetLocally({
        userId: params.userId,
        projectId: params.projectId,
        filename: params.filename,
        srcPath: params.filePathOrBuffer,
      });
      return { storagePath: local.storagePath, publicUrl: local.browserUrl };
    }
  }
  const body =
    typeof params.filePathOrBuffer === "string"
      ? await readFile(params.filePathOrBuffer)
      : params.filePathOrBuffer;

  const { error } = await supabase.storage.from("renders").upload(storagePath, body, {
    contentType: params.contentType,
    upsert: true,
  });

  if (error) {
    if (typeof params.filePathOrBuffer === "string") {
      const local = await saveRenderAssetLocally({
        userId: params.userId,
        projectId: params.projectId,
        filename: params.filename,
        srcPath: params.filePathOrBuffer,
      });
      return { storagePath: local.storagePath, publicUrl: local.browserUrl };
    }
    throw new Error(`Storage upload failed (${storagePath}): ${error.message}`);
  }

  const { data } = supabase.storage.from("renders").getPublicUrl(storagePath);
  return { storagePath, publicUrl: data.publicUrl };
}
