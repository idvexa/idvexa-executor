import type { Page } from "playwright";
import { IdvexaClient } from "../api/idvexa-client.js";
import type { ExecutorConfig } from "../config.js";
import { BrowserManager } from "../browser/browser-manager.js";
import { PageClassifier, type ClassifiablePage } from "../browser/page-classifier.js";
import { SafeNavigator } from "../browser/safe-navigation.js";
import { Logger } from "../logging/logger.js";
import type { AutomationJob, ExecutorOutcome } from "../types/index.js";

export class FlowError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "FlowError";
  }
}

export class TestFlow {
  constructor(
    private readonly client: IdvexaClient,
    private readonly browser: BrowserManager,
    private readonly navigator: SafeNavigator,
    private readonly classifier: PageClassifier,
    private readonly config: ExecutorConfig,
    private readonly logger: Logger,
  ) {}

  async run(job: AutomationJob, isLeaseLost: () => boolean): Promise<ExecutorOutcome> {
    let page: Page | null = null;
    try {
      page = await this.browser.newPage();
      this.ensureLease(isLeaseLost);
      await this.client.progress(job.id, {
        currentStep: "执行器已领取任务",
        customerMessage: "执行器已领取任务，正在准备处理。",
        internalMessage: "Test Flow 已启动本地安全 fixture。",
      });
      await this.navigator.goto(page, this.config.fixtureUrl);

      for (let iteration = 0; iteration < 8; iteration++) {
        this.ensureLease(isLeaseLost);
        const classification = await this.classifier.classify(this.adapter(page));
        this.logger.info("browser", "已识别页面阶段", { job_id: job.id, current_step: classification.state, url: classification.url });
        if (classification.state === "ready") {
          await this.client.progress(job.id, {
            currentStep: "正在检查任务环境",
            customerMessage: "正在检查任务环境。",
            internalMessage: "fixture 页面为 ready。",
          });
          await this.advance(page, isLeaseLost);
        } else if (classification.state === "processing") {
          await this.client.progress(job.id, {
            currentStep: "正在执行测试流程",
            customerMessage: "正在执行测试流程。",
            internalMessage: "fixture 页面为 processing。",
          });
          await this.advance(page, isLeaseLost);
        } else if (classification.state === "user_action_required") {
          await this.client.waitingCustomer(job.id, {
            currentStep: "等待客户操作",
            customerMessage: "需要您本人完成下一步操作，完成后系统将继续处理。",
            internalMessage: "页面要求客户本人完成验证，Executor 停止自动操作。",
          });
          return { kind: "waiting_customer", jobId: job.id, detail: classification.reason };
        } else if (classification.state === "unexpected") {
          await this.client.needsHuman(job.id, `UNEXPECTED_PAGE: ${classification.reason}; URL=${classification.url}`);
          return { kind: "needs_human", jobId: job.id, detail: classification.reason };
        } else {
          await this.client.complete(job.id, { dry_run: true, flow: "test-flow" });
          return { kind: "completed", jobId: job.id, detail: "本地 fixture 流程完成" };
        }
      }
      throw new FlowError("UNEXPECTED_PAGE", "fixture 在限定步骤内没有到达终态");
    } finally {
      if (page) await this.browser.closePage(page);
    }
  }

  private adapter(page: Page): ClassifiablePage {
    return {
      getAttribute: (selector, attribute) => page.locator(selector).first().getAttribute(attribute),
      getText: () => page.locator("body").innerText(),
      url: () => page.url(),
    };
  }

  private async advance(page: Page, isLeaseLost: () => boolean): Promise<void> {
    this.ensureLease(isLeaseLost);
    const button = page.locator("#advance");
    if (!(await button.count())) throw new FlowError("UNEXPECTED_PAGE", "fixture 缺少预定义 advance 控件");
    await button.click();
    await page.waitForTimeout(50);
  }

  private ensureLease(isLeaseLost: () => boolean): void {
    if (isLeaseLost()) throw new FlowError("LEASE_LOST", "Job Lease 已失效，停止浏览器操作");
  }
}
