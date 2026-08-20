import "dotenv/config";
import { IdvexaClient } from "./api/idvexa-client.js";
import { BrowserManager } from "./browser/browser-manager.js";
import { loadConfig } from "./config.js";
import { Executor } from "./executor/executor.js";
import { JobRunner } from "./executor/job-runner.js";
import { Logger } from "./logging/logger.js";

export async function main(): Promise<void> {
  const config = loadConfig();
  const logger = new Logger(config.executorId);
  const client = new IdvexaClient(config);
  const browser = new BrowserManager(config, logger);
  const runner = new JobRunner(client, browser, config, logger);
  const executor = new Executor(client, browser, runner, config, logger);
  const stop = () => executor.requestStop();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  await executor.start();
}

void main().catch((error) => {
  const code = error instanceof Error && "code" in error ? String((error as { code?: unknown }).code) : "STARTUP_FAILED";
  console.error(`${code}: ${error instanceof Error ? error.message : "启动失败"}`);
  process.exitCode = 1;
});
