import { LogLevel } from "./types";

const LOG_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

export class Logger {
  constructor(
    private readonly minLevel: LogLevel,
    private readonly appName: string
  ) {}

  debug(message: string, data?: unknown): void {
    this.write("debug", message, data);
  }

  info(message: string, data?: unknown): void {
    this.write("info", message, data);
  }

  warn(message: string, data?: unknown): void {
    this.write("warn", message, data);
  }

  error(message: string, data?: unknown): void {
    this.write("error", message, data);
  }

  private write(level: LogLevel, message: string, data?: unknown): void {
    if (LOG_ORDER[level] < LOG_ORDER[this.minLevel]) {
      return;
    }

    const entry: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      app: this.appName,
      message
    };

    if (data !== undefined) {
      entry.data = data;
    }

    const serialized = JSON.stringify(entry);

    if (level === "error") {
      console.error(serialized);
      return;
    }

    if (level === "warn") {
      console.warn(serialized);
      return;
    }

    console.log(serialized);
  }
}
