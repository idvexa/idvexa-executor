import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig, SafetyGuardError } from "../src/config.js";
import { RuleBasedPageClassifier } from "../src/browser/page-classifier.js";
import { SafeNavigator, NavigationNotAllowedError } from "../src/browser/safe-navigation.js";
import { HeartbeatController } from "../src/executor/heartbeat.js";
import { IdvexaApiError } from "../src/api/idvexa-client.js";
import { Logger } from "../src/logging/logger.js";

const baseEnv = {
  AUTOMATION_API_TOKEN: "unit-token",
  EXECUTOR_ID: "unit-executor",
  EXECUTOR_MODE: "test",
  AUTOMATION_DRY_RUN: "true",
};

test("config requires test mode and dry run", () => {
  assert.throws(() => loadConfig({ ...baseEnv, AUTOMATION_DRY_RUN: "false" }), (error) => error instanceof SafetyGuardError && error.code === "SAFETY_GUARD_FAILED");
  assert.throws(() => loadConfig({ ...baseEnv, EXECUTOR_MODE: "production" }), SafetyGuardError);
  const config = loadConfig(baseEnv);
  assert.equal(config.executorMode, "test");
  assert.equal(config.dryRun, true);
});

test("safe navigation only permits allowlisted hosts", () => {
  const navigator = new SafeNavigator(new Set(["127.0.0.1", "localhost"]));
  assert.equal(navigator.assertAllowed("http://127.0.0.1:8788/test-flow").hostname, "127.0.0.1");
  assert.throws(() => navigator.assertAllowed("https://evil.example"), NavigationNotAllowedError);
  assert.throws(() => navigator.assertAllowed("file:///C:/secret"), NavigationNotAllowedError);
});

test("rule classifier maps fixture states and safety text", async () => {
  const classifier = new RuleBasedPageClassifier();
  const page = (state: string, text: string) => ({
    getAttribute: async () => state,
    getText: async () => text,
    url: () => "http://127.0.0.1:8788/test-flow",
  });
  assert.equal((await classifier.classify(page("ready", "准备开始"))).state, "ready");
  assert.equal((await classifier.classify(page("processing", "正在处理"))).state, "processing");
  assert.equal((await classifier.classify(page("unexpected", "未知页面"))).state, "unexpected");
  assert.equal((await classifier.classify(page("unexpected", "请客户本人完成 2FA"))).state, "user_action_required");
});

test("heartbeat stops after lease loss", async () => {
  let calls = 0;
  let lost = false;
  const fakeClient = {
    heartbeat: async () => {
      calls += 1;
      throw new IdvexaApiError("lease lost", 409, "job_lease_required");
    },
  } as any;
  const heartbeat = new HeartbeatController(fakeClient, new Logger("heartbeat-unit"), 10, () => { lost = true; });
  heartbeat.start(1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  heartbeat.stop();
  assert.equal(lost, true);
  assert.equal(calls, 1);
  assert.equal(heartbeat.isLeaseLost(), true);
});
