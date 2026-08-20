import assert from "node:assert/strict";
import { test } from "node:test";
import { BrowserManager } from "../src/browser/browser-manager.js";
import { RuleBasedPageClassifier } from "../src/browser/page-classifier.js";
import { SafeNavigator } from "../src/browser/safe-navigation.js";
import { loadConfig } from "../src/config.js";
import { Logger } from "../src/logging/logger.js";
import { startFixtureServer } from "../scripts/fixture-server.js";

test("fixture server and Playwright classify ready, processing, completed", async () => {
  const fixture = await startFixtureServer(0);
  const config = loadConfig({
    AUTOMATION_API_TOKEN: "integration-token",
    EXECUTOR_ID: "integration-executor",
    EXECUTOR_MODE: "test",
    AUTOMATION_DRY_RUN: "true",
    HEADLESS: "true",
    FIXTURE_URL: `${fixture.baseUrl}/test-flow?scenario=success`,
    BROWSER_PROFILE_DIR: `${process.cwd()}/.runtime/integration-profile`,
  });
  const logger = new Logger(config.executorId);
  const browser = new BrowserManager(config, logger);
  const page = await browser.newPage();
  const classifier = new RuleBasedPageClassifier();
  const navigator = new SafeNavigator(config.allowedHosts);
  try {
    await navigator.goto(page, config.fixtureUrl);
    const classify = () => classifier.classify({
      getAttribute: (selector, attribute) => page.locator(selector).first().getAttribute(attribute),
      getText: () => page.locator("body").innerText(),
      url: () => page.url(),
    });
    assert.equal((await classify()).state, "ready");
    await page.locator("#advance").click();
    assert.equal((await classify()).state, "processing");
    await page.locator("#advance").click();
    assert.equal((await classify()).state, "completed");
  } finally {
    await browser.close();
    await fixture.close();
  }
});
