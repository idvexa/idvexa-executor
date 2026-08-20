type LogFields = Record<string, unknown>;

function redact(value: unknown): unknown {
  if (typeof value === "string") {
    return value
      .replace(/Bearer\s+[^\s]+/gi, "Bearer [REDACTED]")
      .replace(/(token|password|cookie|authorization|验证码|密码)\s*[:=]\s*[^\s,]+/gi, "$1=[REDACTED]");
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      output[key.toLowerCase().includes("token") || key.toLowerCase().includes("cookie") || key.toLowerCase().includes("password") ? key : key] =
        key.toLowerCase().includes("token") || key.toLowerCase().includes("cookie") || key.toLowerCase().includes("password") ? "[REDACTED]" : redact(item);
    }
    return output;
  }
  return value;
}

export class Logger {
  constructor(private readonly executorId: string) {}

  info(component: string, message: string, fields: LogFields = {}): void {
    this.write("info", component, message, fields);
  }

  warn(component: string, message: string, fields: LogFields = {}): void {
    this.write("warn", component, message, fields);
  }

  error(component: string, message: string, fields: LogFields = {}): void {
    this.write("error", component, message, fields);
  }

  private write(level: string, component: string, message: string, fields: LogFields): void {
    const record = redact({ timestamp: new Date().toISOString(), level, component, executor_id: this.executorId, message, ...fields });
    console.log(JSON.stringify(record));
  }
}
