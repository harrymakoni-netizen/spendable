import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");

export function loadLocalEnv() {
  for (const name of [".env.local", ".env"]) {
    const file = path.join(ROOT, name);
    if (existsSync(file)) process.loadEnvFile(file);
  }
}

export const has = (flag: string) => process.argv.includes(flag);
export function option(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

export function stop(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

/** Saves what a provider actually returned. Holds public references only, never keys. */
export function saveEvidence(name: string, data: unknown): string {
  const folder = path.join(ROOT, "evidence");
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${new Date().toISOString().replace(/[:.]/g, "-")}-${name}.json`);
  writeFileSync(file, `${JSON.stringify(data, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v), 2)}\n`);
  return path.relative(ROOT, file);
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function explain(error: unknown): string {
  const text = error instanceof Error ? error.message.split("\n")[0]! : String(error);
  return text.slice(0, 220);
}
