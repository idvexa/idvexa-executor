import type { AutomationJob, ClaimResult } from "../types/index.js";
import type { ExecutorConfig } from "../config.js";

export class IdvexaApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "IdvexaApiError";
  }
}

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string };
}

export class IdvexaClient {
  private readonly retryDelaysMs: number[];

  constructor(private readonly config: ExecutorConfig, private readonly fetchImpl: typeof fetch = fetch) {
    this.retryDelaysMs = config.retryDelaysMs;
  }

  async health(): Promise<boolean> {
    try {
      const response = await this.request<{ ok?: boolean }>("GET", "/api/automation/health", undefined, false);
      return response.ok !== false;
    } catch {
      return false;
    }
  }

  async claim(options: { orderId?: number; leaseSeconds?: number } = {}): Promise<ClaimResult> {
    return this.request<ClaimResult>("POST", "/api/automation/jobs/claim", {
      runner_id: this.config.executorId,
      executor_mode: this.config.executorMode,
      ...(options.orderId ? { order_id: options.orderId } : {}),
      ...(options.leaseSeconds ? { lease_seconds: options.leaseSeconds } : {}),
    });
  }

  async heartbeat(jobId: number): Promise<AutomationJob> {
    const result = await this.request<{ job: AutomationJob }>("POST", `/api/automation/jobs/${jobId}/heartbeat`, {
      runner_id: this.config.executorId,
    });
    return result.job;
  }

  async progress(jobId: number, input: { currentStep?: string; customerMessage?: string; internalMessage?: string }): Promise<AutomationJob> {
    const result = await this.request<{ job: AutomationJob }>("POST", `/api/automation/jobs/${jobId}/progress`, {
      runner_id: this.config.executorId,
      current_step: input.currentStep,
      customer_message: input.customerMessage,
      internal_message: input.internalMessage,
    });
    return result.job;
  }

  async waitingCustomer(jobId: number, input: { currentStep?: string; customerMessage: string; internalMessage?: string }): Promise<AutomationJob> {
    const result = await this.request<{ job: AutomationJob }>("POST", `/api/automation/jobs/${jobId}/waiting-customer`, {
      runner_id: this.config.executorId,
      current_step: input.currentStep,
      customer_message: input.customerMessage,
      internal_message: input.internalMessage,
    });
    return result.job;
  }

  async resume(jobId: number): Promise<AutomationJob> {
    const result = await this.request<{ job: AutomationJob }>("POST", `/api/automation/jobs/${jobId}/resume`, {});
    return result.job;
  }

  async needsHuman(jobId: number, reason: string): Promise<AutomationJob> {
    const result = await this.request<{ job: AutomationJob }>("POST", `/api/automation/jobs/${jobId}/needs-human`, {
      runner_id: this.config.executorId,
      reason,
    });
    return result.job;
  }

  async complete(jobId: number, resultJson?: Record<string, unknown>): Promise<AutomationJob> {
    const result = await this.request<{ job: AutomationJob }>("POST", `/api/automation/jobs/${jobId}/complete`, {
      runner_id: this.config.executorId,
      result_json: resultJson ? JSON.stringify(resultJson) : undefined,
    });
    return result.job;
  }

  async fail(jobId: number, input: { errorCode: string; reason: string; retryDelaySeconds?: number }): Promise<AutomationJob> {
    const result = await this.request<{ job: AutomationJob }>("POST", `/api/automation/jobs/${jobId}/fail`, {
      runner_id: this.config.executorId,
      error_code: input.errorCode,
      reason: input.reason,
      retry_delay_seconds: input.retryDelaySeconds,
    });
    return result.job;
  }

  private async request<T>(method: "GET" | "POST", path: string, body?: unknown, auth = true): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retryDelaysMs.length; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.config.apiTimeoutMs);
      try {
        const response = await this.fetchImpl(`${this.config.apiBase}${path}`, {
          method,
          headers: {
            accept: "application/json",
            ...(auth ? { authorization: `Bearer ${this.config.automationApiToken}` } : {}),
            ...(body !== undefined ? { "content-type": "application/json" } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        });
        const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
        if (response.ok && payload?.ok && payload.data !== undefined) return payload.data;
        const message = payload?.error?.message || `IDVexa API HTTP ${response.status}`;
        const error = new IdvexaApiError(message, response.status, payload?.error?.code);
        if (!this.shouldRetry(error, attempt)) throw error;
        lastError = error;
      } catch (error) {
        if (error instanceof IdvexaApiError) {
          if (!this.shouldRetry(error, attempt)) throw error;
          lastError = error;
        } else {
          lastError = error;
          if (attempt >= this.retryDelaysMs.length) throw error;
        }
      } finally {
        clearTimeout(timeout);
      }
      await this.sleep(this.retryDelaysMs[Math.min(attempt, this.retryDelaysMs.length - 1)] || 0);
    }
    throw lastError instanceof Error ? lastError : new Error("IDVexa API 请求失败");
  }

  private shouldRetry(error: IdvexaApiError, attempt: number): boolean {
    return attempt < this.retryDelaysMs.length && (error.status === 408 || error.status === 429 || error.status >= 500);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
