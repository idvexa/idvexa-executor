export type AutomationJobStatus =
  | "queued"
  | "claimed"
  | "running"
  | "waiting_customer"
  | "retry_wait"
  | "needs_human"
  | "completed"
  | "failed"
  | "cancelled";

export type PageState =
  | "ready"
  | "processing"
  | "user_action_required"
  | "completed"
  | "unexpected";

export interface PageClassification {
  state: PageState;
  reason: string;
  url: string;
}

export interface AutomationJob {
  id: number;
  order_id: number;
  order_number: string;
  service_type?: string;
  device_type?: string;
  target_region?: string;
  status: AutomationJobStatus;
  status_text?: string;
  current_step: string | null;
  attempts: number;
  max_attempts: number;
  locked_at: string | null;
  locked_by: string | null;
  lease_expires_at: string | null;
  heartbeat_at: string | null;
  next_run_at: string | null;
  last_error: string | null;
  error_code: string | null;
  executor_mode: "test" | "production" | string;
  completed_at: string | null;
}

export interface ClaimResult {
  job: AutomationJob | null;
  message?: string;
  dry_run?: boolean;
}

export interface ExecutorOutcome {
  kind: "completed" | "waiting_customer" | "needs_human" | "retry" | "lease_lost" | "failed";
  jobId: number;
  detail?: string;
}

export interface ClientRequestOptions {
  retryDelaysMs?: number[];
  timeoutMs?: number;
}
