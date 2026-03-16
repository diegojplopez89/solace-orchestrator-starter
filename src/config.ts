import { LogLevel } from "./types";

type BusType = "local" | "solace";
type WorkflowStoreKind = "memory" | "file";

export interface SolaceConfig {
  enabled: boolean;
  url?: string;
  vpn?: string;
  username?: string;
  password?: string;
  connectRetries: number;
  reconnectRetries: number;
  reconnectRetryWaitMs: number;
  connectTimeoutMs: number;
}

export interface HttpConfig {
  host: string;
  port: number;
}

export interface PersistenceConfig {
  kind: WorkflowStoreKind;
  filePath?: string;
}

export interface AppConfig {
  appName: string;
  environment: string;
  version: string;
  logLevel: LogLevel;
  http: HttpConfig;
  persistence: PersistenceConfig;
  topics: {
    commands: string;
    events: string;
  };
  solace: SolaceConfig;
}

const LOG_LEVELS: LogLevel[] = ["debug", "info", "warn", "error"];

function readOptionalString(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key];
  if (value === undefined || value.trim() === "") {
    return undefined;
  }

  return value.trim();
}

function readString(env: NodeJS.ProcessEnv, key: string, defaultValue?: string): string {
  return readOptionalString(env, key) ?? defaultValue ?? (() => {
    throw new Error(`Missing environment variable: ${key}`);
  })();
}

function readBoolean(env: NodeJS.ProcessEnv, key: string, defaultValue: boolean): boolean {
  const value = readOptionalString(env, key);
  if (value === undefined) {
    return defaultValue;
  }

  return value.toLowerCase() === "true";
}

function readOptionalNumber(env: NodeJS.ProcessEnv, key: string): number | undefined {
  const value = readOptionalString(env, key);
  if (value === undefined) {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid numeric environment variable: ${key}`);
  }

  return parsed;
}

function readNumber(env: NodeJS.ProcessEnv, key: string, defaultValue: number): number {
  return readOptionalNumber(env, key) ?? defaultValue;
}

function readTopic(
  env: NodeJS.ProcessEnv,
  preferredKey: string,
  legacyKey: string,
  defaultValue: string
): string {
  return readOptionalString(env, preferredKey)
    ?? readOptionalString(env, legacyKey)
    ?? defaultValue;
}

function readBusType(env: NodeJS.ProcessEnv): BusType {
  const busType = readOptionalString(env, "BUS_TYPE")?.toLowerCase();
  if (busType === "local" || busType === "solace") {
    return busType;
  }

  return readBoolean(env, "SOLACE_ENABLED", false) ? "solace" : "local";
}

function readWorkflowStoreKind(env: NodeJS.ProcessEnv): WorkflowStoreKind {
  const value = readOptionalString(env, "WORKFLOW_STORE")?.toLowerCase();
  if (value === "memory" || value === "file") {
    return value;
  }

  return "memory";
}

function buildSolaceUrl(env: NodeJS.ProcessEnv): string {
  const explicitUrl = readOptionalString(env, "SOLACE_URL");
  if (explicitUrl) {
    return explicitUrl;
  }

  const host = readString(env, "SOLACE_HOST", "localhost");
  const port = readNumber(env, "SOLACE_PORT", 55555);
  return `tcp://${host}:${port}`;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const logLevelRaw = readString(env, "LOG_LEVEL", "info").toLowerCase();
  const logLevel: LogLevel = LOG_LEVELS.includes(logLevelRaw as LogLevel)
    ? (logLevelRaw as LogLevel)
    : "info";

  const httpPort = readOptionalNumber(env, "HTTP_PORT")
    ?? readOptionalNumber(env, "PORT")
    ?? readOptionalNumber(env, "METRICS_PORT")
    ?? 3000;
  const busType = readBusType(env);
  const workflowStoreKind = readWorkflowStoreKind(env);
  const solaceEnabled = busType === "solace";

  const solace: SolaceConfig = solaceEnabled
    ? {
        enabled: true,
        url: buildSolaceUrl(env),
        vpn: readString(env, "SOLACE_VPN", "default"),
        username: readString(env, "SOLACE_USERNAME"),
        password: readString(env, "SOLACE_PASSWORD"),
        connectRetries: readNumber(env, "SOLACE_CONNECT_RETRIES", 3),
        reconnectRetries: readNumber(env, "SOLACE_RECONNECT_ATTEMPTS", 10),
        reconnectRetryWaitMs: readNumber(env, "SOLACE_RECONNECT_DELAY_MS", 3000),
        connectTimeoutMs: readNumber(env, "SOLACE_CONNECT_TIMEOUT_MS", 8000)
      }
    : {
        enabled: false,
        connectRetries: 0,
        reconnectRetries: 0,
        reconnectRetryWaitMs: 0,
        connectTimeoutMs: 0
      };

  return {
    appName: readString(env, "APP_NAME", "solace-orchestrator-starter"),
    environment: readOptionalString(env, "APP_ENV") ?? readString(env, "NODE_ENV", "development"),
    version: readString(env, "APP_VERSION", "0.1.0"),
    logLevel,
    http: {
      host: readString(env, "HTTP_HOST", "0.0.0.0"),
      port: httpPort
    },
    persistence:
      workflowStoreKind === "file"
        ? {
            kind: "file",
            filePath: readString(env, "WORKFLOW_STORE_PATH", "./data/workflows.json")
          }
        : {
            kind: "memory"
          },
    topics: {
      commands: readTopic(env, "COMMAND_TOPIC", "ORCH_IN_TOPIC", "orchestrator/command"),
      events: readTopic(env, "EVENT_TOPIC", "ORCH_OUT_TOPIC", "orchestrator/event")
    },
    solace
  };
}
