import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  createUpdaterStateStore,
  FOCUS_CHECK_COOLDOWN_MS,
} = require("./updater-state.cjs");

test("updater state transitions through checking, downloading, downloaded, and active job guard", () => {
  const events = [];
  const store = createUpdaterStateStore({
    supported: true,
    currentVersion: "1.0.4",
    onEmit: (snapshot) => events.push(snapshot),
  });

  assert.equal(store.getSnapshot().status, "idle");

  store.markChecking();
  assert.equal(store.getSnapshot().status, "checking");

  store.markAvailable("1.0.5");
  assert.equal(store.getSnapshot().status, "available");
  assert.equal(store.getSnapshot().availableVersion, "1.0.5");

  store.markProgress(47.6);
  assert.equal(store.getSnapshot().status, "downloading");
  assert.equal(store.getSnapshot().percent, 48);

  store.markDownloaded("1.0.5");
  assert.equal(store.getSnapshot().status, "downloaded");
  assert.equal(store.getSnapshot().percent, 100);

  // While a render job is active, install must defer until completion unless forced
  store.setActiveJobsCount(1);
  const canInstallNow = store.requestInstall();
  assert.equal(canInstallNow, false);
  assert.equal(store.getSnapshot().pendingInstallOnJobsComplete, true);
  assert.equal(store.requestInstall({ force: true }), true);
  assert.equal(store.getSnapshot().pendingInstallOnJobsComplete, false);

  store.setActiveJobsCount(1);
  assert.equal(store.requestInstall(), false);
  // Once job finishes, store signals ready for immediate deferred install
  const shouldAutoInstall = store.setActiveJobsCount(0);
  assert.equal(shouldAutoInstall, true);
  assert.ok(events.length >= 5);
});

test("shouldRunAutoCheck enforces 2-minute cooldown and skips while checking/downloading", () => {
  const store = createUpdaterStateStore({
    supported: true,
    currentVersion: "1.0.4",
  });

  assert.equal(store.shouldRunAutoCheck(1_000_000), true);
  store.recordCheckAttempt(1_000_000);

  // Within cooldown -> skipped
  assert.equal(store.shouldRunAutoCheck(1_000_000 + FOCUS_CHECK_COOLDOWN_MS - 1000), false);
  // After cooldown -> allowed
  assert.equal(store.shouldRunAutoCheck(1_000_000 + FOCUS_CHECK_COOLDOWN_MS + 1000), true);

  // Already downloaded -> do not re-check repeatedly
  store.markDownloaded("1.0.5");
  assert.equal(store.shouldRunAutoCheck(1_000_000 + FOCUS_CHECK_COOLDOWN_MS * 10), false);
});
