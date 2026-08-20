import type { PageClassification, PageState } from "../types/index.js";

export interface ClassifiablePage {
  getAttribute(selector: string, attribute: string): Promise<string | null>;
  getText(): Promise<string>;
  url(): string;
}

export interface PageClassifier {
  classify(page: ClassifiablePage): Promise<PageClassification>;
}

const stateMap: Record<string, PageState> = {
  ready: "ready",
  processing: "processing",
  "user-action-required": "user_action_required",
  completed: "completed",
  unexpected: "unexpected",
};

export class RuleBasedPageClassifier implements PageClassifier {
  async classify(page: ClassifiablePage): Promise<PageClassification> {
    const url = page.url();
    const text = await page.getText();
    const sensitivePattern = /captcha|验证码|sms|短信|2fa|two-factor|password|密码|security verification|identity verification/i;
    if (sensitivePattern.test(text)) {
      return { state: "user_action_required", reason: "页面要求客户本人完成安全或验证操作", url };
    }
    const rawState = await page.getAttribute("[data-idvexa-state]", "data-idvexa-state");
    const state = rawState ? stateMap[rawState] : undefined;
    return {
      state: state || "unexpected",
      reason: state ? `识别到页面阶段 ${state}` : "未识别到受支持的页面阶段",
      url,
    };
  }
}
