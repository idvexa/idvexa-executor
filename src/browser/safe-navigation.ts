import type { Page } from "playwright";

export class NavigationNotAllowedError extends Error {
  readonly code = "NAVIGATION_NOT_ALLOWED";
}

export class SafeNavigator {
  constructor(private readonly allowedHosts: Set<string>, private readonly timeoutMs = 15000) {}

  assertAllowed(rawUrl: string): URL {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new NavigationNotAllowedError("URL 无法解析，已拒绝导航");
    }
    if (!['http:', 'https:'].includes(url.protocol) || !this.allowedHosts.has(url.hostname.toLowerCase())) {
      throw new NavigationNotAllowedError(`不在白名单内的 URL 已拒绝：${url.protocol}//${url.hostname}`);
    }
    return url;
  }

  async goto(page: Page, rawUrl: string): Promise<void> {
    const url = this.assertAllowed(rawUrl);
    await page.goto(url.toString(), { waitUntil: "domcontentloaded", timeout: this.timeoutMs });
  }
}
