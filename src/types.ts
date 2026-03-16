export type LogLevel = "debug" | "info" | "warn" | "error";

export interface OrchestratorCommand {
  type: string;
  payload?: Record<string, unknown>;
  correlationId?: string;
}

export interface OrchestratorEvent {
  type: string;
  status: "ok" | "error";
  payload: Record<string, unknown>;
  correlationId?: string;
}
