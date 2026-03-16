import { LogLevel } from "./types";

export interface SolaceConfig {
  enabled: boolean;
  url?: string;
  vpn?: string;
  username?: string;
  password?: string;
}

export interface AppConfig {
  appName: string;
  logLevel: LogLevel;
  topics: {
    commands: string;
    events: string;
  };
  solace: SolaceConfig;
}

const LOG_LEVELS: LogLevel[] = ["debug", "info", "warn", "error"];

function readString(env: NodeJS.ProcessEnv, key: string, defaultValue?: string): string {
  const value = env[key];
  if (value !== undefined && value.trim() !== "") {
    return value.trim();
  }

  if (defaultValue !== undefined) {
    return defaultValue;
  }

  throw new Error(`Missing environment variable: ${key}`);
}

function readBoolean(env: NodeJS.ProcessEnv, key: string, defaultValue: boolean): boolean {
  const value = env[key];
  if (value === undefined || value.trim() === "") {
    return defaultValue;
  }

  return value.trim().toLowerCase() === "true";
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const logLevelRaw = readString(env, "LOG_LEVEL", "info").toLowerCase();
  const logLevel: LogLevel = LOG_LEVELS.includes(logLevelRaw as LogLevel)
    ? (logLevelRaw as LogLevel)
    : "info";

  const solaceEnabled = readBoolean(env, "SOLACE_ENABLED", false);

  const solace: SolaceConfig = solaceEnabled
    ? {
        enabled: true,
        url: readString(env, "SOLACE_URL"),
        vpn: readString(env, "SOLACE_VPN"),
        username: readString(env, "SOLACE_USERNAME"),
        password: readString(env, "SOLACE_PASSWORD")
      }
    : {
        enabled: false
      };

  return {
    appName: readString(env, "APP_NAME", "solace-orchestrator-starter"),
    logLevel,
    topics: {
      commands: readString(env, "ORCH_IN_TOPIC", "orchestrator/command"),
      events: readString(env, "ORCH_OUT_TOPIC", "orchestrator/event")
    },
    solace
  };
}
