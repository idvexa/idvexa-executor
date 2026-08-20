import { IdvexaClient } from "../api/idvexa-client.js";
import { assertTestJob, type ExecutorConfig } from "../config.js";
import { BrowserManager } from "../browser/browser-manager.js";
import { Logger } from "../logging/logger.js";
import type { ExecutorOutcome } from "../types/index.js";
import { JobRunner } from "./job-runner.js";

export class Executor {
  private stopping = false;

  constructor(
    private readonly client: IdvexaClient,
    private readonly browser: BrowserManager,
    private readonly runner: JobRunner,
    private readonly config: ExecutorConfig,
    private readonly logger: Logger,
  ) {}

  requestStop(): void {
    this.stopping = true;
  }

  async runOnce(): Promise<ExecutorOutcome | null> {
    const claim = await this.client.claim(
      this.config.testOrderIds.size ? { orderId: [...this.config.testOrderIds][0] } : {},
    );
    if (!claim.job) {
      this.logger.info("executor", "Waiting for job...", { current_step: "idle" });
      return null;
    }
    assertTestJob(claim.job, this.config);
    this.logger.info("job", "Job claimed", { job_id: claim.job.id, current_step: claim.job.current_step, order: claim.job.order_number });
    return this.runner.run(claim.job);
  }

  async start(): Promise<void> {
    this.stopping = false;
    const connected = await this.client.health();
    this.logger.info("executor", "IDVexa Executor", {
      api: connected ? "Connected" : "Unavailable",
      mode: "TEST",
      dry_run: "ON",
      browser: this.config.headless ? "headless" : "visible",
    });
    while (!this.stopping) {
      try {
        await this.runOnce();
      } catch (error) {
        this.logger.error("executor", "轮询或执行失败", { reason: error instanceof Error ? error.message : "unknown" });
      }
      if (!this.stopping) await new Promise((resolve) => setTimeout(resolve, this.config.pollIntervalMs));
    }
    await this.browser.close();
    this.logger.info("executor", "Executor 已优雅退出");
  }
}
