import { IdvexaApiError, IdvexaClient } from "../api/idvexa-client.js";
import { Logger } from "../logging/logger.js";

export class HeartbeatController {
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  private lost = false;
  private consecutiveFailures = 0;

  constructor(
    private readonly client: IdvexaClient,
    private readonly logger: Logger,
    private readonly intervalMs: number,
    private readonly onLeaseLost: () => void,
  ) {}

  start(jobId: number): void {
    this.stop();
    this.stopped = false;
    this.lost = false;
    this.consecutiveFailures = 0;
    this.timer = setInterval(() => void this.tick(jobId), this.intervalMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  isLeaseLost(): boolean {
    return this.lost;
  }

  private async tick(jobId: number): Promise<void> {
    if (this.stopped || this.lost) return;
    try {
      await this.client.heartbeat(jobId);
      this.consecutiveFailures = 0;
    } catch (error) {
      if (error instanceof IdvexaApiError && (error.status === 401 || error.status === 403 || error.status === 409)) {
        this.markLost(jobId, error.message);
        return;
      }
      this.consecutiveFailures += 1;
      this.logger.warn("heartbeat", "Heartbeat 暂时失败", { job_id: jobId, consecutive_failures: this.consecutiveFailures });
      if (this.consecutiveFailures >= 3) this.markLost(jobId, "连续 Heartbeat 失败");
    }
  }

  private markLost(jobId: number, reason: string): void {
    this.lost = true;
    this.stop();
    this.logger.error("heartbeat", "已失去 Job Lease，停止继续操作", { job_id: jobId, reason, error_code: "LEASE_LOST" });
    this.onLeaseLost();
  }
}
