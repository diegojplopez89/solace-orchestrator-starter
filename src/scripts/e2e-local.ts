import "dotenv/config";

import { randomUUID } from "node:crypto";

import { LocalBus } from "../bus/local-bus";
import { loadConfig } from "../config";
import { Logger } from "../logger";
import { OrchestratorService } from "../orchestrator";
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

async function run(): Promise<void> {
  const config = loadConfig({
    ...process.env,
    SOLACE_ENABLED: "false"
  });

  const logger = new Logger(config.logLevel, `${config.appName}-e2e-local`);
  const bus = new LocalBus();
  const orchestrator = new OrchestratorService(bus, config, logger);

  const correlationId = `e2e-local-${randomUUID()}`;

  const eventPromise = new Promise<OrchestratorEvent>((resolve) => {
    void bus.subscribe(config.topics.events, async (message) => {
      const event = toEvent(message.payload);
      if (!event) {
        return;
      }

      if (event.correlationId === correlationId) {
        resolve(event);
      }
    });
  });

  try {
    await orchestrator.start();

    await bus.publish(config.topics.commands, {
      type: "ping",
      payload: {
        source: "e2e-local-script"
      },
      correlationId
    });

    const event = await withTimeout(eventPromise, 3_000);

    if (event.type !== "pong" || event.status !== "ok") {
      throw new Error(`Unexpected event payload: ${JSON.stringify(event)}`);
    }

    console.log(
      JSON.stringify({
        result: "PASS",
        message: "LocalBus ping/pong flow is healthy.",
        correlationId,
        event
      })
    );
  } finally {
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
