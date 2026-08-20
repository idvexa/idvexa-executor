import path from "node:path";
import { fileURLToPath } from "node:url";

export interface ExecutorConfig {
  apiBase: string;
  automationApiToken: string;
  executorId: string;
  executorMode: "test";
  dryRun: true;
  headless: boolean;
  browserChannel?: string;
  pollIntervalMs: number;
  heartbeatIntervalMs: number;
  apiTimeoutMs: number;
  debugScreenshots: boolean;
  fixtureUrl: string;
  allowedHosts: Set<string>;
  profileDir: string;
  screenshotDir: string;
  testOrderIds: Set<number>;
  retryDelaysMs: number[];
}

export class SafetyGuardError extends Error {
  readonly code = "SAFETY_GUARD_FAILED";
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === "") return fallback;
  return value.toLowerCase() === "true";
}

function int(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function loadConfig(env: Record<string, string | undefined> = process.env): ExecutorConfig {
  const token = env.AUTOMATION_API_TOKEN?.trim() || "";
  const executorId = env.EXECUTOR_ID?.trim() || "";
  const mode = env.EXECUTOR_MODE?.trim() || "test";
  const dryRun = bool(env.AUTOMATION_DRY_RUN, true);
  if (!token) throw new SafetyGuardError("AUTOMATION_API_TOKEN 未配置");
  if (!executorId) throw new SafetyGuardError("EXECUTOR_ID 未配置");
  if (mode !== "test" || !dryRun) {
    throw new SafetyGuardError("V1 只允许 EXECUTOR_MODE=test 且 AUTOMATION_DRY_RUN=true");
  }

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const allowedHosts = new Set(["127.0.0.1", "localhost"]);
  for (const host of (env.ALLOWED_HOSTS || "").split(",").map((item) => item.trim()).filter(Boolean)) {
    allowedHosts.add(host.toLowerCase());
  }
  const testOrderIds = new Set(
    (env.TEST_ORDER_IDS || "")
      .split(",")
      .map((item) => Number(item.trim()))
      .filter((item) => Number.isInteger(item) && item > 0),
  );

  return {
    apiBase: (env.IDVEXA_API_BASE || "https://idvexa.xyz").replace(/\/$/, ""),
    automationApiToken: token,
    executorId,
    executorMode: "test",
    dryRun: true,
    headless: bool(env.HEADLESS, false),
    browserChannel: env.BROWSER_CHANNEL?.trim() || undefined,
    pollIntervalMs: int(env.POLL_INTERVAL_MS, 5000, 250, 300000),
    heartbeatIntervalMs: int(env.HEARTBEAT_INTERVAL_MS, 30000, 1000, 300000),
    apiTimeoutMs: int(env.API_TIMEOUT_MS, 15000, 1000, 120000),
    debugScreenshots: bool(env.DEBUG_SCREENSHOTS, false),
    fixtureUrl: env.FIXTURE_URL || "http://127.0.0.1:8788/test-flow?scenario=success",
    allowedHosts,
    profileDir: env.BROWSER_PROFILE_DIR || path.join(root, ".runtime", "browser-profile"),
    screenshotDir: env.SCREENSHOT_DIR || path.join(root, ".runtime", "screenshots"),
    testOrderIds,
    retryDelaysMs: [2000, 5000, 10000, 30000],
  };
}

export function assertTestJob(job: { executor_mode?: string; order_id?: number }, config: ExecutorConfig): void {
  if (job.executor_mode !== "test") throw new SafetyGuardError("Job 不是明确标记的 test 任务，拒绝处理");
  if (config.testOrderIds.size && !config.testOrderIds.has(Number(job.order_id))) {
    throw new SafetyGuardError(`Job ${job.order_id} 不在 TEST_ORDER_IDS 白名单中`);
  }
}
