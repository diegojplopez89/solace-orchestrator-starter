import { LocalBus } from "./bus/local-bus";
import { SolaceBus } from "./bus/solace-bus";
import { loadConfig } from "./config";
import { ControlPlaneServer } from "./control-plane";
import { Logger } from "./logger";
import { OrchestratorService } from "./orchestrator";
import { FileWorkflowStore, InMemoryWorkflowStore, WorkflowStateStore } from "./persistence";
import { loadRuntimeEnvironment } from "./runtime-env";

async function main(): Promise<void> {
  loadRuntimeEnvironment();

  const config = loadConfig();
  const logger = new Logger(config.logLevel, config.appName);

  const bus = config.solace.enabled
    ? new SolaceBus(config.solace, logger)
    : new LocalBus();

  const workflowStore: WorkflowStateStore =
    config.persistence.kind === "file" && config.persistence.filePath
      ? new FileWorkflowStore(config.persistence.filePath)
      : new InMemoryWorkflowStore();

  logger.info("Workflow store configured.", {
    kind: config.persistence.kind,
    filePath: config.persistence.filePath
  });

  const orchestrator = new OrchestratorService(bus, config, logger, workflowStore);
  const controlPlane = new ControlPlaneServer(orchestrator, config, logger);

  let localDemoTimer: NodeJS.Timeout | undefined;

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    logger.info(`Received ${signal}. Shutting down.`);

    if (localDemoTimer) {
      clearInterval(localDemoTimer);
      localDemoTimer = undefined;
    }

    try {
      await controlPlane.stop();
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
  await controlPlane.start();

  if (!config.solace.enabled) {
    logger.warn(
      "Running local in-memory mode and publishing demo ping commands every 30s."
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
