export interface AsyncSemaphore {
  acquire: (options?: {
    onWait?: () => void | Promise<void>;
    shouldCancel?: () => Promise<boolean>;
    pollCancelMs?: number;
  }) => Promise<() => void>;
  activeCount: () => number;
  waitingCount: () => number;
  maxPermits: number;
}

/**
 * Bounded async semaphore so multiple videos can run AI/STT/B-Roll stages concurrently
 * while limiting heavy Chromium + FFmpeg renders to protect host CPU/RAM.
 */
export function createAsyncSemaphore(maxPermits = 1): AsyncSemaphore {
  const limit = Math.max(1, Math.floor(maxPermits));
  let active = 0;
  const waiters: Array<() => void> = [];

  const release = () => {
    active = Math.max(0, active - 1);
    const next = waiters.shift();
    if (next) {
      active++;
      next();
    }
  };

  return {
    maxPermits: limit,
    activeCount: () => active,
    waitingCount: () => waiters.length,
    async acquire(options) {
      if (active < limit) {
        active++;
        return release;
      }

      if (options?.onWait) {
        await Promise.resolve(options.onWait()).catch(() => undefined);
      }

      return new Promise<() => void>((resolve, reject) => {
        let settled = false;
        let cancelTimer: ReturnType<typeof setInterval> | null = null;

        const onGranted = () => {
          if (settled) {
            release();
            return;
          }
          settled = true;
          if (cancelTimer) clearInterval(cancelTimer);
          resolve(release);
        };

        waiters.push(onGranted);

        if (options?.shouldCancel) {
          cancelTimer = setInterval(() => {
            if (settled) return;
            void options
              .shouldCancel!()
              .then((cancelled) => {
                if (cancelled && !settled) {
                  settled = true;
                  if (cancelTimer) clearInterval(cancelTimer);
                  const idx = waiters.indexOf(onGranted);
                  if (idx !== -1) waiters.splice(idx, 1);
                  reject(new Error("JOB_CANCELLED_BY_USER"));
                }
              })
              .catch(() => undefined);
          }, options.pollCancelMs ?? 1200);
        }
      });
    },
  };
}

export const maxConcurrentJobs = Math.max(
  1,
  Math.min(6, Number(process.env.WORKER_CONCURRENCY || "3") || 3),
);

export const maxConcurrentRenders = Math.max(
  1,
  Math.min(2, Number(process.env.WORKER_RENDER_CONCURRENCY || "1") || 1),
);

export const renderSemaphore = createAsyncSemaphore(maxConcurrentRenders);
