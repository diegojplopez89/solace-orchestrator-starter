import "dotenv/config";

import { LocalBus } from "./bus/local-bus";
import { SolaceBus } from "./bus/solace-bus";
import { loadConfig } from "./config";
import { Logger } from "./logger";
import { OrchestratorService } from "./orchestrator";

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = new Logger(config.logLevel, config.appName);

  const bus = config.solace.enabled
    ? new SolaceBus(config.solace, logger)
    : new LocalBus();

  const orchestrator = new OrchestratorService(bus, config, logger);

  let localDemoTimer: NodeJS.Timeout | undefined;

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    logger.info(`Received ${signal}. Shutting down.`);

    if (localDemoTimer) {
      clearInterval(localDemoTimer);
      localDemoTimer = undefined;
    }

    try {
      await orchestrator.stop();
      process.exit(0);
    } catch (error) {
      logger.error("Shutdown failed.", {
        error: error instanceof Error ? error.message : String(error)
      });
      process.exit(1);
    }
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });

  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  await orchestrator.start();

  if (!config.solace.enabled) {
    logger.warn(
      "SOLACE_ENABLED=false. Running local in-memory mode and publishing demo ping commands every 30s."
    );

    const publishDemoPing = async (): Promise<void> => {
      await bus.publish(config.topics.commands, {
        type: "ping",
        payload: {
          source: "local-demo"
        },
        correlationId: `demo-${Date.now()}`
      });
    };

    await publishDemoPing();
    localDemoTimer = setInterval(() => {
      void publishDemoPing();
    }, 30_000);
  }
}

void main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: "error",
      message: "Fatal startup error.",
      data: {
        error: message
      }
    })
  );

  process.exit(1);
});
