import "dotenv/config";

import { randomUUID } from "node:crypto";

import { SolaceBus } from "../bus/solace-bus";
import { loadConfig } from "../config";
import { Logger } from "../logger";
import { BusMessage } from "../bus/message-bus";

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

async function run(): Promise<void> {
  const config = loadConfig();

  if (!config.solace.enabled) {
    throw new Error(
      "This script requires SOLACE_ENABLED=true. Update your .env or environment variables."
    );
  }

  const logger = new Logger(config.logLevel, `${config.appName}-e2e-broker`);
  const correlationId = `e2e-${randomUUID()}`;
  const testTopic = `${config.topics.commands}/e2e-test`;

  console.error(`[e2e] Starting broker pub/sub test. correlationId=${correlationId}`);

  const subscriberBus = new SolaceBus(config.solace, logger);
  const publisherBus = new SolaceBus(config.solace, logger);

  let messageReceived = false;
  let resolveReceived: () => void;
  const receivedPromise = new Promise<void>((resolve) => {
    resolveReceived = resolve;
  });

  try {
    console.error("[e2e] Connecting subscriber...");
    await subscriberBus.connect();

    console.error("[e2e] Subscribing to test topic...");
    await subscriberBus.subscribe(testTopic, async (message: BusMessage) => {
      if (!isRecord(message.payload)) {
        return;
      }

      const payload = message.payload as Record<string, unknown>;
      if (payload.correlationId === correlationId) {
        console.error("[e2e] Received matching message!");
        messageReceived = true;
        resolveReceived();
      }
    });

    console.error("[e2e] Connecting publisher...");
    await publisherBus.connect();

    const testPayload = {
      kind: "e2e-broker-test",
      correlationId,
      sentAt: new Date().toISOString(),
      source: "e2e-solace-script"
    };

    console.error("[e2e] Publishing test message...");
    await publisherBus.publish(testTopic, testPayload);

    console.error("[e2e] Waiting for message reception...");
    await withTimeout(receivedPromise, 10_000);

    if (!messageReceived) {
      throw new Error("Message was not received within timeout");
    }

    console.log(
      JSON.stringify({
        result: "PASS",
        message: "Solace broker pub/sub round-trip succeeded",
        correlationId,
        topic: testTopic
      })
    );
  } finally {
    console.error("[e2e] Cleaning up...");

    try {
      await subscriberBus.disconnect();
    } catch (error) {
      console.error(`[e2e] Subscriber disconnect error: ${error}`);
    }

    try {
      await publisherBus.disconnect();
    } catch (error) {
      console.error(`[e2e] Publisher disconnect error: ${error}`);
    }
  }
}

void run()
  .then(() => {
    console.error("[e2e] Test completed successfully. Exiting.");
    process.exit(0);
  })
  .catch((error) => {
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
