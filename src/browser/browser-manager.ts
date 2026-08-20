import fs from "node:fs/promises";
import type { BrowserContext, Page } from "playwright";
import { chromium } from "playwright";
import type { ExecutorConfig } from "../config.js";
import { Logger } from "../logging/logger.js";

export class BrowserManager {
  private context: BrowserContext | null = null;
  private launching: Promise<BrowserContext> | null = null;

  constructor(private readonly config: ExecutorConfig, private readonly logger: Logger) {}

  async launch(): Promise<BrowserContext> {
    if (this.context) return this.context;
    if (this.launching) return this.launching;
    this.launching = this.createContext();
    try {
      this.context = await this.launching;
      return this.context;
    } finally {
      this.launching = null;
    }
  }

  async newPage(): Promise<Page> {
    const context = await this.launch();
    const page = await context.newPage();
    page.on("crash", () => this.logger.error("browser", "BROWSER_CRASH", { job_id: undefined }));
    return page;
  }

  async closePage(page: Page): Promise<void> {
    await page.close().catch(() => undefined);
  }

  isAlive(): boolean {
    return this.context !== null && !this.context.pages().some(() => false);
  }

  async recover(): Promise<void> {
    await this.close();
    await this.launch();
  }

  async close(): Promise<void> {
    const context = this.context;
    this.context = null;
    if (context) await context.close().catch(() => undefined);
  }

  private async createContext(): Promise<BrowserContext> {
    await fs.mkdir(this.config.profileDir, { recursive: true });
    const options = {
      headless: this.config.headless,
      ...(this.config.browserChannel ? { channel: this.config.browserChannel } : {}),
    } as const;
    const context = await chromium.launchPersistentContext(this.config.profileDir, options);
    this.logger.info("browser", "浏览器已启动", { headless: this.config.headless, channel: this.config.browserChannel || "chromium" });
    return context;
  }
}
