import { randomUUID } from "node:crypto";
import { AppConfig } from "./config";
import { BusMessage, MessageBus } from "./bus/message-bus";
import { Logger } from "./logger";
import { OrchestratorCommand, OrchestratorEvent } from "./types";

export class OrchestratorService {
  private running = false;

  constructor(
    private readonly bus: MessageBus,
    private readonly config: AppConfig,
    private readonly logger: Logger
  ) {}

  async start(): Promise<void> {
    if (this.running) {
      return;
    }

    await this.bus.connect();
    await this.bus.subscribe(this.config.topics.commands, async (message) => {
      await this.handleCommand(message);
    });

    this.running = true;
    this.logger.info("Orchestrator started.", {
      inputTopic: this.config.topics.commands,
      outputTopic: this.config.topics.events
    });
  }

  async stop(): Promise<void> {
    if (!this.running) {
      return;
    }

    await this.bus.disconnect();
    this.running = false;
    this.logger.info("Orchestrator stopped.");
  }

  private async handleCommand(message: BusMessage): Promise<void> {
    const command = this.normalizeCommand(message.payload);

    this.logger.info("Command received.", {
      type: command.type,
      correlationId: command.correlationId,
      topic: message.topic
    });

    try {
      const event = await this.routeCommand(command);
      await this.bus.publish(
        this.config.topics.events,
        event,
        command.correlationId
          ? {
              "x-correlation-id": command.correlationId
            }
          : undefined
      );

      this.logger.info("Event published.", {
        type: event.type,
        status: event.status,
        correlationId: event.correlationId,
        topic: this.config.topics.events
      });
    } catch (error) {
      const fallbackEvent: OrchestratorEvent = {
        type: "command.failed",
        status: "error",
        correlationId: command.correlationId,
        payload: {
          reason: error instanceof Error ? error.message : String(error),
          receivedType: command.type
        }
      };

      await this.bus.publish(this.config.topics.events, fallbackEvent);

      this.logger.error("Command processing failed.", {
        correlationId: command.correlationId,
        receivedType: command.type,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  private normalizeCommand(payload: unknown): OrchestratorCommand {
    if (!payload || typeof payload !== "object") {
      return {
        type: "invalid",
        payload: {
          receivedPayload: payload
        }
      };
    }

    const candidate = payload as Record<string, unknown>;

    const normalizedPayload =
      candidate.payload && typeof candidate.payload === "object"
        ? (candidate.payload as Record<string, unknown>)
        : {};

    return {
      type: typeof candidate.type === "string" ? candidate.type : "unknown",
      correlationId:
        typeof candidate.correlationId === "string"
          ? candidate.correlationId
          : undefined,
      payload: normalizedPayload
    };
  }

  private async routeCommand(
    command: OrchestratorCommand
  ): Promise<OrchestratorEvent> {
    switch (command.type) {
      case "ping":
        return {
          type: "pong",
          status: "ok",
          correlationId: command.correlationId,
          payload: {
            source: this.config.appName,
            timestamp: new Date().toISOString()
          }
        };

      case "start-workflow": {
        const requestedWorkflowId = command.payload?.workflowId;
        const workflowId =
          typeof requestedWorkflowId === "string" && requestedWorkflowId.length > 0
            ? requestedWorkflowId
            : randomUUID();

        return {
          type: "workflow.accepted",
          status: "ok",
          correlationId: command.correlationId,
          payload: {
            workflowId,
            acceptedAt: new Date().toISOString(),
            input: command.payload
          }
        };
      }

      case "invalid":
        return {
          type: "command.invalid",
          status: "error",
          correlationId: command.correlationId,
          payload: {
            reason: "Payload was not a JSON object with a command type."
          }
        };

      default:
        return {
          type: "command.unknown",
          status: "error",
          correlationId: command.correlationId,
          payload: {
            reason: "Unknown command type.",
            receivedType: command.type
          }
        };
    }
  }
}
