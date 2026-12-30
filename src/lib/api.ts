export class ApiError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

const OFFLINE = "You seem to be offline. Nothing was changed. Try again once you’re connected.";

export async function api<T = { ok: true }>(path: string, options: { body?: unknown; method?: "GET" | "POST" | "DELETE" } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method: options.method ?? "POST",
      headers: { "content-type": "application/json" },
      body: options.method === "GET" ? undefined : JSON.stringify(options.body ?? {}),
      cache: "no-store",
    });
  } catch {
    throw new ApiError("OFFLINE", OFFLINE);
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: { code: string; message: string } }) | null;
  if (!response.ok || !data) {
    throw new ApiError(data?.error?.code ?? "UNKNOWN", data?.error?.message ?? "That didn’t work. Refresh to see the latest state before trying again.");
  }
  return data;
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "That didn’t work. Try again.");

/** Server values carry bigint. Once sent as JSON they arrive as decimal strings. */
export type Json<T> = T extends bigint ? string : T extends Date ? string : T extends (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T;
export function toJson<T>(value: T): Json<T> {
  return JSON.parse(JSON.stringify(value, (_key, v: unknown) => (typeof v === "bigint" ? v.toString() : v))) as Json<T>;
}

export const shorten = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
