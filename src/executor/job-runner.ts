import { IdvexaApiError, IdvexaClient } from "../api/idvexa-client.js";
import { assertTestJob, SafetyGuardError, type ExecutorConfig } from "../config.js";
import { BrowserManager } from "../browser/browser-manager.js";
import { RuleBasedPageClassifier } from "../browser/page-classifier.js";
import { NavigationNotAllowedError, SafeNavigator } from "../browser/safe-navigation.js";
import { TestFlow, FlowError } from "../flows/test-flow.js";
import { Logger } from "../logging/logger.js";
import type { AutomationJob, ExecutorOutcome } from "../types/index.js";
import { HeartbeatController } from "./heartbeat.js";

export class JobRunner {
  constructor(
    private readonly client: IdvexaClient,
    private readonly browser: BrowserManager,
    private readonly config: ExecutorConfig,
    private readonly logger: Logger,
  ) {}

  async run(job: AutomationJob): Promise<ExecutorOutcome> {
    assertTestJob(job, this.config);
    const heartbeat = new HeartbeatController(
      this.client,
      this.logger,
      this.config.heartbeatIntervalMs,
      () => undefined,
    );
    heartbeat.start(job.id);
    const classifier = new RuleBasedPageClassifier();
    const flow = new TestFlow(
      this.client,
      this.browser,
      new SafeNavigator(this.config.allowedHosts, this.config.apiTimeoutMs),
      classifier,
      this.config,
      this.logger,
    );

    try {
      const result = await flow.run(job, () => heartbeat.isLeaseLost());
      return result;
    } catch (error) {
      if (heartbeat.isLeaseLost() || (error instanceof FlowError && error.code === "LEASE_LOST")) {
        this.logger.warn("job", "Lease 已丢失，未再调用状态变更接口", { job_id: job.id, current_step: job.current_step });
        return { kind: "lease_lost", jobId: job.id, detail: "LEASE_LOST" };
      }
      if (error instanceof SafetyGuardError) throw error;
      if (error instanceof NavigationNotAllowedError) {
        await this.client.needsHuman(job.id, `${error.code}: ${error.message}`);
        return { kind: "needs_human", jobId: job.id, detail: error.code };
      }
      const reason = error instanceof Error ? error.message : "未知执行异常";
      const isBrowserCrash = /browser|chromium|playwright/i.test(reason);
      const errorCode = isBrowserCrash ? "NETWORK_TEMPORARY" : "EXECUTOR_INTERNAL_ERROR";
      this.logger.error("job", "Test Flow 执行异常", { job_id: job.id, error_code: errorCode, reason });
      try {
        await this.client.fail(job.id, { errorCode, reason: `BROWSER_EXECUTOR: ${reason}` });
        return { kind: "retry", jobId: job.id, detail: reason };
      } catch (reportError) {
        if (reportError instanceof IdvexaApiError && reportError.status === 409) {
          return { kind: "lease_lost", jobId: job.id, detail: "上报失败且 Lease 已失效" };
        }
        throw reportError;
      }
    } finally {
      heartbeat.stop();
    }
  }
}
