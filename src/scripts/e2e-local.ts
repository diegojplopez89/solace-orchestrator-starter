import { randomUUID } from "node:crypto";
import { request } from "node:http";

import { LocalBus } from "../bus/local-bus";
import { loadConfig } from "../config";
import { ControlPlaneServer } from "../control-plane";
import { Logger } from "../logger";
import { OrchestratorService } from "../orchestrator";
import { InMemoryWorkflowStore } from "../persistence";
import { OrchestratorEvent } from "../types";

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out after ${timeoutMs}ms waiting for event.`));
    }, timeoutMs);

    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function toEvent(payload: unknown): OrchestratorEvent | null {
  if (!isRecord(payload)) {
    return null;
  }

  const type = payload.type;
  const status = payload.status;
  const correlationId = payload.correlationId;
  const eventPayload = payload.payload;

  if (typeof type !== "string") {
    return null;
  }

  if (status !== "ok" && status !== "error") {
    return null;
  }

  return {
    type,
    status,
    correlationId: typeof correlationId === "string" ? correlationId : undefined,
    payload: isRecord(eventPayload) ? eventPayload : {}
  };
}

function waitForEvent(
  bus: LocalBus,
  topic: string,
  correlationId: string,
  expectedType: string
): Promise<OrchestratorEvent> {
  return new Promise<OrchestratorEvent>((resolve) => {
    void bus.subscribe(topic, async (message) => {
      const event = toEvent(message.payload);
      if (!event) {
        return;
      }

      if (event.correlationId === correlationId && event.type === expectedType) {
        resolve(event);
      }
    });
  });
}

function httpGet(
  port: number,
  path: string,
  responseType: "json" | "text"
): Promise<{ statusCode: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: "GET"
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on("end", () => {
          const rawBody = Buffer.concat(chunks).toString("utf8");
          resolve({
            statusCode: res.statusCode ?? 0,
            body: responseType === "json" ? JSON.parse(rawBody) : rawBody
          });
        });
      }
    );

    req.on("error", reject);
    req.end();
  });
}

async function run(): Promise<void> {
  const config = loadConfig({
    ...process.env,
    BUS_TYPE: "local",
    WORKFLOW_STORE: "memory",
    HTTP_HOST: "127.0.0.1",
    HTTP_PORT: "0",
    APP_ENV: "test"
  });

  const logger = new Logger(config.logLevel, `${config.appName}-e2e-local`);
  const bus = new LocalBus();
  const orchestrator = new OrchestratorService(
    bus,
    config,
    logger,
    new InMemoryWorkflowStore()
  );
  const controlPlane = new ControlPlaneServer(orchestrator, config, logger);
  const workflowId = `wf-${randomUUID()}`;

  const pingCorrelationId = `e2e-local-ping-${randomUUID()}`;
  const startCorrelationId = `e2e-local-start-${randomUUID()}`;
  const stepCorrelationId = `e2e-local-step-${randomUUID()}`;
  const completeCorrelationId = `e2e-local-complete-${randomUUID()}`;

  try {
    await orchestrator.start();
    await controlPlane.start();

    const pingEventPromise = waitForEvent(bus, config.topics.events, pingCorrelationId, "pong");

    await bus.publish(config.topics.commands, {
      type: "ping",
      payload: {
        source: "e2e-local-script"
      },
      correlationId: pingCorrelationId
    });

    const pingEvent = await withTimeout(pingEventPromise, 3_000);

    if (pingEvent.type !== "pong" || pingEvent.status !== "ok") {
      throw new Error(`Unexpected ping response: ${JSON.stringify(pingEvent)}`);
    }

    const acceptedEventPromise = waitForEvent(
      bus,
      config.topics.events,
      startCorrelationId,
      "workflow.accepted"
    );

    await bus.publish(config.topics.commands, {
      type: "start-workflow",
      payload: {
        workflowId,
        job: "sync-users"
      },
      correlationId: startCorrelationId
    });

    const acceptedEvent = await withTimeout(acceptedEventPromise, 3_000);
    if (acceptedEvent.status !== "ok") {
      throw new Error(`Unexpected workflow acceptance: ${JSON.stringify(acceptedEvent)}`);
    }

    const stepEventPromise = waitForEvent(
      bus,
      config.topics.events,
      stepCorrelationId,
      "workflow.step.confirmed"
    );

    await bus.publish(config.topics.commands, {
      type: "workflow.step-completed",
      payload: {
        workflowId,
        stepName: "fetch-users",
        result: {
          count: 3
        }
      },
      correlationId: stepCorrelationId
    });

    const stepEvent = await withTimeout(stepEventPromise, 3_000);
    if (stepEvent.status !== "ok") {
      throw new Error(`Unexpected workflow step response: ${JSON.stringify(stepEvent)}`);
    }

    const finishedEventPromise = waitForEvent(
      bus,
      config.topics.events,
      completeCorrelationId,
      "workflow.finished"
    );

    await bus.publish(config.topics.commands, {
      type: "workflow.completed",
      payload: {
        workflowId,
        finalStatus: "completed",
        result: {
          syncedUsers: 3
        }
      },
      correlationId: completeCorrelationId
    });

    const finishedEvent = await withTimeout(finishedEventPromise, 3_000);
    if (finishedEvent.status !== "ok") {
      throw new Error(`Unexpected workflow completion response: ${JSON.stringify(finishedEvent)}`);
    }

    const controlPlanePort = controlPlane.getPort();
    if (!controlPlanePort) {
      throw new Error("Control plane did not bind to a port.");
    }

    const healthResponse = await httpGet(controlPlanePort, "/health", "json");
    const metricsResponse = await httpGet(controlPlanePort, "/metrics", "text");
    const workflowResponse = await httpGet(
      controlPlanePort,
      `/workflows/${encodeURIComponent(workflowId)}`,
      "json"
    );

    if (healthResponse.statusCode !== 200) {
      throw new Error(`Health endpoint returned ${healthResponse.statusCode}.`);
    }

    if (workflowResponse.statusCode !== 200) {
      throw new Error(`Workflow endpoint returned ${workflowResponse.statusCode}.`);
    }

    const metricsBody = String(metricsResponse.body);
    if (!metricsBody.includes("orchestrator_commands_received_total 4")) {
      throw new Error(`Metrics endpoint missing command count: ${metricsBody}`);
    }

    if (!metricsBody.includes('orchestrator_workflows_by_status{status="completed"} 1')) {
      throw new Error(`Metrics endpoint missing completed workflow count: ${metricsBody}`);
    }

    console.log(
      JSON.stringify({
        result: "PASS",
        message: "LocalBus orchestration flow and control plane are healthy.",
        workflowId,
        pingEvent,
        acceptedEvent,
        stepEvent,
        finishedEvent,
        health: healthResponse.body,
        workflow: workflowResponse.body
      })
    );
  } finally {
    await controlPlane.stop();
    await orchestrator.stop();
  }
}

void run().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);

  console.error(
    JSON.stringify({
      result: "FAIL",
      message,
      at: new Date().toISOString()
    })
  );

  process.exit(1);
});
