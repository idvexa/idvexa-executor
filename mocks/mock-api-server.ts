import http from "node:http";
import { randomUUID } from "node:crypto";
import type { AutomationJob } from "../src/types/index.js";

export interface MockApiOptions {
  jobs?: Partial<AutomationJob>[];
  token?: string;
}

export interface MockApiHandle {
  baseUrl: string;
  jobs: Map<number, AutomationJob>;
  close: () => Promise<void>;
}

function json(response: http.ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

export async function startMockApiServer(options: MockApiOptions = {}): Promise<MockApiHandle> {
  const token = options.token || "mock-token";
  const jobs = new Map<number, AutomationJob>();
  const initial = options.jobs || [{ order_id: 1, order_number: "TEST-0001", executor_mode: "test" }];
  for (const [index, raw] of initial.entries()) {
    const id = raw.id || index + 1;
    jobs.set(id, {
      id,
      order_id: raw.order_id || id,
      order_number: raw.order_number || `TEST-${id}`,
      service_type: "问题诊断",
      device_type: "fixture",
      target_region: "local",
      status: "queued",
      current_step: "待处理",
      attempts: 0,
      max_attempts: 3,
      locked_at: null,
      locked_by: null,
      lease_expires_at: null,
      heartbeat_at: null,
      next_run_at: null,
      last_error: null,
      error_code: null,
      executor_mode: "test",
      completed_at: null,
      ...raw,
    } as AutomationJob);
  }

  const server = http.createServer(async (request, response) => {
    if (request.headers.authorization !== `Bearer ${token}` && request.url !== "/api/automation/health") {
      json(response, 401, { ok: false, error: { code: "unauthorized", message: "unauthorized" } });
      return;
    }
    const url = new URL(request.url || "/", "http://127.0.0.1");
    const body = await readBody(request);
    const parts = url.pathname.split("/").filter(Boolean);
    if (request.method === "GET" && url.pathname === "/api/automation/health") {
      json(response, 200, { ok: true, data: { ok: true } });
      return;
    }
    if (request.method !== "POST" || parts[0] !== "api" || parts[1] !== "automation" || parts[2] !== "jobs") {
      json(response, 404, { ok: false, error: { code: "not_found", message: "not found" } });
      return;
    }

    if (parts[3] === "claim") {
      const candidate = [...jobs.values()].find((job) => job.status === "queued" && job.executor_mode === body.executor_mode && (!body.order_id || job.order_id === body.order_id));
      if (!candidate) {
        json(response, 200, { ok: true, data: { job: null, message: "当前无待执行任务", dry_run: true } });
        return;
      }
      candidate.status = "claimed";
      candidate.locked_by = body.runner_id;
      candidate.locked_at = new Date().toISOString();
      candidate.lease_expires_at = new Date(Date.now() + 90000).toISOString();
      candidate.heartbeat_at = candidate.locked_at;
      candidate.attempts += 1;
      json(response, 200, { ok: true, data: { job: candidate, dry_run: true } });
      return;
    }

    const jobId = Number(parts[3]);
    const job = jobs.get(jobId);
    if (!job) {
      json(response, 404, { ok: false, error: { code: "job_not_found", message: "job not found" } });
      return;
    }
    const action = parts[4];
    const runner = body.runner_id;
    if (action === "heartbeat") {
      if (job.locked_by !== runner || !["claimed", "running"].includes(job.status)) return json(response, 409, { ok: false, error: { code: "job_lease_required", message: "lease lost" } });
      job.heartbeat_at = new Date().toISOString();
      job.lease_expires_at = new Date(Date.now() + 90000).toISOString();
      json(response, 200, { ok: true, data: { job } });
      return;
    }
    if (action === "resume") {
      if (["waiting_customer", "needs_human"].includes(job.status)) job.status = "queued";
      json(response, 200, { ok: true, data: { job, changed: true } });
      return;
    }
    if (job.locked_by !== runner && !["completed", "failed"].includes(job.status)) return json(response, 409, { ok: false, error: { code: "job_lease_required", message: "lease lost" } });
    if (action === "progress") {
      job.status = "running";
      job.current_step = body.current_step || job.current_step;
      json(response, 200, { ok: true, data: { job } });
      return;
    }
    if (action === "waiting-customer") {
      job.status = "waiting_customer";
      job.current_step = body.current_step || "等待客户操作";
      job.locked_by = null;
      json(response, 200, { ok: true, data: { job } });
      return;
    }
    if (action === "needs-human") {
      job.status = "needs_human";
      job.locked_by = null;
      json(response, 200, { ok: true, data: { job } });
      return;
    }
    if (action === "complete") {
      job.status = "completed";
      job.completed_at = new Date().toISOString();
      job.locked_by = null;
      json(response, 200, { ok: true, data: { job } });
      return;
    }
    if (action === "fail") {
      job.status = body.error_code === "NETWORK_TEMPORARY" ? "retry_wait" : "failed";
      job.last_error = body.reason || null;
      job.error_code = body.error_code || null;
      job.locked_by = null;
      json(response, 200, { ok: true, data: { job } });
      return;
    }
    json(response, 404, { ok: false, error: { code: "not_found", message: "not found" } });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    jobs,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}

async function readBody(request: http.IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, any>; } catch { return {}; }
}
