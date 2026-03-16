import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";

function readEnvFileArgument(argv: string[]): string | undefined {
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];

    if (argument === "--env-file") {
      return argv[index + 1];
    }

    if (argument.startsWith("--env-file=")) {
      return argument.slice("--env-file=".length);
    }
  }

  return undefined;
}

function applyEnvFile(filePath: string, protectedKeys: Set<string>, required: boolean): void {
  const absolutePath = resolve(process.cwd(), filePath);
  if (!existsSync(absolutePath)) {
    if (required) {
      throw new Error(`Environment file not found: ${absolutePath}`);
    }

    return;
  }

  const parsed = parse(readFileSync(absolutePath));
  for (const [key, value] of Object.entries(parsed)) {
    if (protectedKeys.has(key)) {
      continue;
    }

    process.env[key] = value;
  }
}

export function loadRuntimeEnvironment(argv: string[] = process.argv.slice(2)): void {
  const protectedKeys = new Set(Object.keys(process.env));
  const explicitEnvFile = readEnvFileArgument(argv);
  const candidates: string[] = [];

  applyEnvFile(".env", protectedKeys, false);

  const environmentName = process.env.APP_ENV ?? process.env.NODE_ENV;
  if (environmentName) {
    candidates.push(`config/${environmentName}.env`);
  }

  if (explicitEnvFile) {
    candidates.push(explicitEnvFile);
  }

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) {
      continue;
    }

    seen.add(candidate);
    applyEnvFile(candidate, protectedKeys, candidate === explicitEnvFile && explicitEnvFile !== undefined);
  }
}