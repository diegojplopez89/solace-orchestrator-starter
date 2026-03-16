import { randomUUID } from "node:crypto";
import { AppConfig } from "./config";
import { BusMessage, MessageBus } from "./bus/message-bus";
import { Logger } from "./logger";
import { OrchestratorCommand, OrchestratorEvent } from "./types";
import { HealthAndMetrics } from "./health";
import { WorkflowStore } from "./persistence";

export class OrchestratorService {
  private running = false;
  private readonly health = new HealthAndMetrics();
  private readonly workflows = new WorkflowStore();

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

  getHealth() {
    return this.health.getHealth(this.running, "0.1.0", this.config.appName);
  }

  getMetrics() {
    return this.health.getMetrics();
  }

  getWorkflows() {
    return this.workflows.list();
  }

  private async handleCommand(message: BusMessage): Promise<void> {
    const startTime = Date.now();
    const command = this.normalizeCommand(message.payload);
    this.health.recordCommandReceived();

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

      this.health.recordEventPublished();
      const latency = Date.now() - startTime;
      this.health.recordLatency(latency);

      this.logger.info("Event published.", {
        type: event.type,
        status: event.status,
        correlationId: event.correlationId,
        topic: this.config.topics.events,
        latency_ms: latency
      });
    } catch (error) {
      this.health.recordError();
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

        // Create workflow in store with pending status
        this.workflows.create(workflowId, command.payload || {});
        this.logger.debug("Workflow created.", {
          workflowId,
          input: command.payload
        });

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

      case "workflow.step-completed": {
        const workflowId = command.payload?.workflowId;
        const stepName = command.payload?.stepName;

        if (!workflowId || !stepName) {
          return {
            type: "workflow.step.failed",
            status: "error",
            correlationId: command.correlationId,
            payload: {
              reason: "Missing workflowId or stepName in payload"
            }
          };
        }

        const workflow = this.workflows.get(workflowId as string);
        if (!workflow) {
          return {
            type: "workflow.step.failed",
            status: "error",
            correlationId: command.correlationId,
            payload: {
              reason: "Workflow not found",
              workflowId
            }
          };
        }

        // Add step to workflow
        this.workflows.addStep(workflowId as string, {
          name: stepName as string,
                   status: "completed",
          completedAt: new Date().toISOString(),
          result: command.payload?.result || {}
        });

        this.logger.debug("Workflow step recorded.", {
          workflowId,
          stepName
        });

        return {
          type: "workflow.step.confirmed",
          status: "ok",
          correlationId: command.correlationId,
          payload: {
            workflowId,
            stepName,
            confirmedAt: new Date().toISOString()
          }
        };
      }

      case "workflow.completed": {
        const workflowId = command.payload?.workflowId;
        const finalStatus = command.payload?.finalStatus || "completed";

        if (!workflowId) {
          return {
            type: "workflow.completion.failed",
            status: "error",
            correlationId: command.correlationId,
            payload: {
              reason: "Missing workflowId in payload"
            }
          };
        }

        const workflow = this.workflows.get(workflowId as string);
        if (!workflow) {
          return {
            type: "workflow.completion.failed",
            status: "error",
            correlationId: command.correlationId,
            payload: {
              reason: "Workflow not found",
              workflowId
            }
          };
        }

        // Update workflow status
        this.workflows.update(workflowId as string, {
         status: (finalStatus === "completed" || finalStatus === "failed") ? finalStatus : "completed",
         output: (command.payload?.result || {}) as Record<string, unknown>
        });

        this.logger.debug("Workflow completed.", {
          workflowId,
          finalStatus
        });

        return {
          type: "workflow.finished",
          status: "ok",
          correlationId: command.correlationId,
          payload: {
            workflowId,
            finalStatus,
            completedAt: new Date().toISOString(),
            workflow: this.workflows.get(workflowId as string)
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
