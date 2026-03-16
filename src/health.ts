export interface HealthStatus {
  status: "healthy" | "degraded" | "unhealthy";
  timestamp: string;
  uptime_ms: number;
  bus_connected: boolean;
  version: string;
  environment: string;
}

export interface Metrics {
  commands_received: number;
  events_published: number;
  errors: number;
  average_command_latency_ms: number;
  last_command_at?: string;
  last_error_at?: string;
}

export class HealthAndMetrics {
  private startTime = Date.now();
  private metrics: Metrics = {
    commands_received: 0,
    events_published: 0,
    errors: 0,
    average_command_latency_ms: 0
  };

  private latencies: number[] = [];

  recordCommandReceived(): void {
    this.metrics.commands_received++;
    this.metrics.last_command_at = new Date().toISOString();
  }

  recordEventPublished(): void {
    this.metrics.events_published++;
  }

  recordError(): void {
    this.metrics.errors++;
    this.metrics.last_error_at = new Date().toISOString();
  }

  recordLatency(ms: number): void {
    this.latencies.push(ms);
    if (this.latencies.length > 1000) {
      this.latencies.shift();
    }
    this.metrics.average_command_latency_ms =
      this.latencies.reduce((a, b) => a + b, 0) / this.latencies.length;
  }

  getHealth(
    busConnected: boolean,
    version: string,
    environment: string
  ): HealthStatus {
    const uptime = Date.now() - this.startTime;
    const errorRate = this.metrics.commands_received > 0
      ? (this.metrics.errors / this.metrics.commands_received) * 100
      : 0;

    let status: "healthy" | "degraded" | "unhealthy" = "healthy";
    if (!busConnected) {
      status = "unhealthy";
    } else if (errorRate > 5) {
      status = "degraded";
    }

    return {
      status,
      timestamp: new Date().toISOString(),
      uptime_ms: uptime,
      bus_connected: busConnected,
      version,
      environment
    };
  }

  getMetrics(): Metrics {
    return { ...this.metrics };
  }
}
