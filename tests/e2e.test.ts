import assert from "node:assert/strict";
import { test } from "node:test";
import { IdvexaApiError, IdvexaClient } from "../src/api/idvexa-client.js";
import { BrowserManager } from "../src/browser/browser-manager.js";
import { RuleBasedPageClassifier } from "../src/browser/page-classifier.js";
import { SafeNavigator } from "../src/browser/safe-navigation.js";
import { loadConfig } from "../src/config.js";
import { JobRunner } from "../src/executor/job-runner.js";
import { TestFlow } from "../src/flows/test-flow.js";
import { Logger } from "../src/logging/logger.js";
import { startMockApiServer } from "../mocks/mock-api-server.js";
import { startFixtureServer } from "../scripts/fixture-server.js";
import { JobRunner as Runner } from "../src/executor/job-runner.js";

async function runScenario(scenario: string, jobId: number) {
  const fixture = await startFixtureServer(0);
  const api = await startMockApiServer({ jobs: [{ id: jobId, order_id: jobId, order_number: `TEST-${jobId}`, executor_mode: "test" }] });
  const config = loadConfig({
    IDVEXA_API_BASE: api.baseUrl,
    AUTOMATION_API_TOKEN: "mock-token",
    EXECUTOR_ID: `e2e-${jobId}`,
    EXECUTOR_MODE: "test",
    AUTOMATION_DRY_RUN: "true",
    HEADLESS: "true",
    FIXTURE_URL: `${fixture.baseUrl}/test-flow?scenario=${scenario}`,
    HEARTBEAT_INTERVAL_MS: "1000",
    BROWSER_PROFILE_DIR: `${process.cwd()}/.runtime/e2e-profile-${jobId}`,
  });
  const logger = new Logger(config.executorId);
  const client = new IdvexaClient(config);
  const browser = new BrowserManager(config, logger);
  try {
    const claimed = await client.claim({ orderId: jobId });
    assert.ok(claimed.job);
    const runner = new JobRunner(client, browser, config, logger);
    const outcome = await runner.run(claimed.job);
    return { outcome, job: api.jobs.get(jobId)! };
  } finally {
    await browser.close();
    await fixture.close();
    await api.close();
  }
}

test("E2E success completes test job", async () => {
  const result = await runScenario("success", 101);
  assert.equal(result.outcome.kind, "completed");
  assert.equal(result.job.status, "completed");
});

test("E2E user action pauses safely", async () => {
  const result = await runScenario("waiting_customer", 102);
  assert.equal(result.outcome.kind, "waiting_customer");
  assert.equal(result.job.status, "waiting_customer");
});

test("E2E unexpected page goes to human", async () => {
  const result = await runScenario("unexpected", 103);
  assert.equal(result.outcome.kind, "needs_human");
  assert.equal(result.job.status, "needs_human");
});

test("E2E browser startup crash is safely reported for retry", async () => {
  const api = await startMockApiServer({ jobs: [{ id: 104, order_id: 104, order_number: "TEST-104", executor_mode: "test" }] });
  const config = loadConfig({
    IDVEXA_API_BASE: api.baseUrl,
    AUTOMATION_API_TOKEN: "mock-token",
    EXECUTOR_ID: "e2e-crash",
    EXECUTOR_MODE: "test",
    AUTOMATION_DRY_RUN: "true",
    HEADLESS: "true",
    FIXTURE_URL: "http://127.0.0.1:8788/test-flow?scenario=success",
  });
  const logger = new Logger(config.executorId);
  const client = new IdvexaClient(config);
  const claimed = await client.claim({ orderId: 104 });
  assert.ok(claimed.job);
  const crashedBrowser = { newPage: async () => { throw new Error("BROWSER_CRASH"); }, close: async () => undefined } as any;
  const result = await new Runner(client, crashedBrowser, config, logger).run(claimed.job);
  assert.equal(result.kind, "retry");
  assert.equal(api.jobs.get(104)?.status, "retry_wait");
  await api.close();
});

test("E2E lease loss prevents later state mutation", async () => {
  const fixture = await startFixtureServer(0);
  const config = loadConfig({
    IDVEXA_API_BASE: "http://mock.invalid",
    AUTOMATION_API_TOKEN: "mock-token",
    EXECUTOR_ID: "e2e-lease-loss",
    EXECUTOR_MODE: "test",
    AUTOMATION_DRY_RUN: "true",
    HEADLESS: "true",
    FIXTURE_URL: `${fixture.baseUrl}/test-flow?scenario=success`,
  });
  const calls: string[] = [];
  const leaseLostClient = {
    progress: async () => { calls.push("progress"); throw new Error("lease lost"); },
    fail: async () => { calls.push("fail"); throw new IdvexaApiError("lease lost", 409, "job_lease_required"); },
    heartbeat: async () => { throw new IdvexaApiError("lease lost", 409, "job_lease_required"); },
  } as any;
  const browser = new BrowserManager(config, new Logger(config.executorId));
  const job = {
    id: 105, order_id: 105, order_number: "TEST-105", status: "claimed", current_step: "待处理", attempts: 1, max_attempts: 3,
    locked_at: new Date().toISOString(), locked_by: config.executorId, lease_expires_at: new Date(Date.now() + 10000).toISOString(),
    heartbeat_at: new Date().toISOString(), next_run_at: null, last_error: null, error_code: null, executor_mode: "test", completed_at: null,
  } as any;
  try {
    const result = await new Runner(leaseLostClient, browser, config, new Logger(config.executorId)).run(job);
    assert.equal(result.kind, "lease_lost");
    assert.deepEqual(calls, ["progress", "fail"]);
  } finally {
    await browser.close();
    await fixture.close();
  }
});
