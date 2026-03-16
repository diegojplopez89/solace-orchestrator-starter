import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { AddressInfo } from "node:net";
import { AppConfig } from "./config";
import { Logger } from "./logger";
import { OrchestratorService } from "./orchestrator";

function statusCodeForHealth(status: "healthy" | "degraded" | "unhealthy"): number {
  return status === "unhealthy" ? 503 : 200;
}

function escapeLabelValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\"/g, '\\"').replace(/\n/g, "\\n");
}

export class ControlPlaneServer {
  private server: Server | undefined;

  constructor(
    private readonly orchestrator: OrchestratorService,
    private readonly config: AppConfig,
    private readonly logger: Logger
  ) {}

  async start(): Promise<void> {
    if (this.server) {
      return;
    }

    const server = createServer((request, response) => {
      void this.handleRequest(request, response);
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.config.http.port, this.config.http.host, () => {
        server.off("error", reject);
        resolve();
      });
    });

    this.server = server;
    this.logger.info("Control plane started.", {
      host: this.config.http.host,
      port: this.getPort()
    });
  }

  async stop(): Promise<void> {
    if (!this.server) {
      return;
    }

    const server = this.server;
    this.server = undefined;

    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    this.logger.info("Control plane stopped.");
  }

  getPort(): number | undefined {
    const address = this.server?.address();
    if (!address || typeof address === "string") {
      return undefined;
    }

    return (address as AddressInfo).port;
  }

  private async handleRequest(
    request: IncomingMessage,
    response: ServerResponse
  ): Promise<void> {
    if (request.method !== "GET") {
      this.sendJson(response, 405, {
        error: "Method not allowed"
      });
      return;
    }

    const requestUrl = new URL(
      request.url ?? "/",
      `http://${request.headers.host ?? `${this.config.http.host}:${this.getPort() ?? this.config.http.port}`}`
    );

    if (requestUrl.pathname === "/") {
      this.sendJson(response, 200, {
        name: this.config.appName,
        version: this.config.version,
        environment: this.config.environment,
        endpoints: ["/health", "/ready", "/metrics", "/workflows"]
      });
      return;
    }

    if (requestUrl.pathname === "/health") {
      const health = this.orchestrator.getHealth();
      this.sendJson(response, statusCodeForHealth(health.status), health);
      return;
    }

    if (requestUrl.pathname === "/ready") {
      const health = this.orchestrator.getHealth();
      this.sendJson(response, health.bus_connected ? 200 : 503, {
        ready: health.bus_connected,
        ...health
      });
      return;
    }

    if (requestUrl.pathname === "/metrics") {
      this.sendText(response, 200, this.renderMetrics(), "text/plain; version=0.0.4");
      return;
    }

    if (requestUrl.pathname === "/workflows") {
      this.sendJson(response, 200, {
        items: this.orchestrator.getWorkflows()
      });
      return;
    }

    if (requestUrl.pathname.startsWith("/workflows/")) {
      const workflowId = decodeURIComponent(requestUrl.pathname.slice("/workflows/".length));
      const workflow = this.orchestrator.getWorkflow(workflowId);

      if (!workflow) {
        this.sendJson(response, 404, {
          error: "Workflow not found",
          workflowId
        });
        return;
      }

      this.sendJson(response, 200, workflow);
      return;
    }

    this.sendJson(response, 404, {
      error: "Not found",
      path: requestUrl.pathname
    });
  }

  private renderMetrics(): string {
    const metrics = this.orchestrator.getMetrics();
    const health = this.orchestrator.getHealth();
    const workflows = this.orchestrator.getWorkflows();
    const workflowCounts = {
      pending: 0,
      running: 0,
      completed: 0,
      failed: 0
    };

    for (const workflow of workflows) {
      workflowCounts[workflow.status] += 1;
    }

    const healthCode =
      health.status === "healthy" ? 2 : health.status === "degraded" ? 1 : 0;

    return [
      "# HELP orchestrator_commands_received_total Total commands received by the orchestrator.",
      "# TYPE orchestrator_commands_received_total counter",
      `orchestrator_commands_received_total ${metrics.commands_received}`,
      "# HELP orchestrator_events_published_total Total events published by the orchestrator.",
      "# TYPE orchestrator_events_published_total counter",
      `orchestrator_events_published_total ${metrics.events_published}`,
      "# HELP orchestrator_errors_total Total command processing errors.",
      "# TYPE orchestrator_errors_total counter",
      `orchestrator_errors_total ${metrics.errors}`,
      "# HELP orchestrator_average_command_latency_ms Average command latency in milliseconds.",
      "# TYPE orchestrator_average_command_latency_ms gauge",
      `orchestrator_average_command_latency_ms ${metrics.average_command_latency_ms}`,
      "# HELP orchestrator_uptime_ms Process uptime in milliseconds.",
      "# TYPE orchestrator_uptime_ms gauge",
      `orchestrator_uptime_ms ${health.uptime_ms}`,
      "# HELP orchestrator_ready Indicates whether the orchestrator is ready to receive traffic.",
      "# TYPE orchestrator_ready gauge",
      `orchestrator_ready ${health.bus_connected ? 1 : 0}`,
      "# HELP orchestrator_health_status Numeric health status where healthy=2, degraded=1, unhealthy=0.",
      "# TYPE orchestrator_health_status gauge",
      `orchestrator_health_status{status="${escapeLabelValue(health.status)}"} ${healthCode}`,
      "# HELP orchestrator_workflows_total Total workflows stored in memory.",
      "# TYPE orchestrator_workflows_total gauge",
      `orchestrator_workflows_total ${workflows.length}`,
      "# HELP orchestrator_workflows_by_status Workflows grouped by status.",
      "# TYPE orchestrator_workflows_by_status gauge",
      `orchestrator_workflows_by_status{status="pending"} ${workflowCounts.pending}`,
      `orchestrator_workflows_by_status{status="running"} ${workflowCounts.running}`,
      `orchestrator_workflows_by_status{status="completed"} ${workflowCounts.completed}`,
      `orchestrator_workflows_by_status{status="failed"} ${workflowCounts.failed}`
    ].join("\n");
  }

  private sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
    response.statusCode = statusCode;
    response.setHeader("content-type", "application/json; charset=utf-8");
    response.setHeader("cache-control", "no-store");
    response.end(JSON.stringify(payload));
  }

  private sendText(
    response: ServerResponse,
    statusCode: number,
    payload: string,
    contentType: string
  ): void {
    response.statusCode = statusCode;
    response.setHeader("content-type", contentType);
    response.setHeader("cache-control", "no-store");
    response.end(`${payload}\n`);
  }
}