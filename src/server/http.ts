import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { env, isIntegration } from "@/config/env";
import { MoneyError } from "@/domain/money";
import { SplitError } from "@/domain/split";
import { ProviderError } from "@/providers/errors";
import { db } from "./db";
import { AppError } from "./errors";
import { log } from "./log";

const PRIVATE_HEADERS = { "cache-control": "private, no-store", "referrer-policy": "no-referrer" };

export function json(body: unknown, status = 200): NextResponse {
  const text = JSON.stringify(body, (_key, value: unknown) => (typeof value === "bigint" ? value.toString() : value));
  return new NextResponse(text, { status, headers: { "content-type": "application/json", ...PRIVATE_HEADERS } });
}

export function errorResponse(error: unknown, where: string): NextResponse {
  if (error instanceof AppError) return json({ error: { code: error.code, message: error.message } }, error.status);
  if (error instanceof MoneyError || error instanceof SplitError) {
    return json({ error: { code: error.code, message: error.message } }, 422);
  }
  if (error instanceof z.ZodError) {
    return json({ error: { code: "BAD_INPUT", message: "Something in that form needs fixing. Check it and try again." } }, 400);
  }
  if (error instanceof ProviderError) {
    log("warn", "provider_error", { where, provider: error.provider, code: error.code });
    return json({ error: { code: error.code, message: error.message } }, error.retryable ? 503 : 502);
  }
  log("error", "unhandled", { where, error });
  const network = error instanceof Error && /fetch failed|timed? ?out|HTTP request failed|took too long/i.test(error.message);
  return json(
    {
      error: network
        ? { code: "NETWORK", message: "The network didn’t answer. Nothing was changed. Try again in a moment." }
        : { code: "INTERNAL", message: "That didn’t work on our side. Refresh to see the latest state before trying again." },
    },
    network ? 503 : 500,
  );
}

/** Same-origin check for every state change. Cookies are SameSite=Lax as a second layer. */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (origin !== new URL(env().APP_ORIGIN).origin || (site !== null && site !== "same-origin")) {
    throw new AppError(403, "CROSS_SITE", "That request didn’t come from Spendable.");
  }
}

export async function rateLimit(bucket: string, limit: number, windowSeconds: number): Promise<void> {
  const [row] = await db()<{ hits: number }[]>`
    insert into public.rate_limits (bucket, window_start)
    values (${bucket}, to_timestamp(floor(extract(epoch from now()) / ${windowSeconds}) * ${windowSeconds}))
    on conflict (bucket, window_start) do update set hits = public.rate_limits.hits + 1
    returning hits`;
  if (row!.hits > limit) throw new AppError(429, "SLOW_DOWN", "Too many tries. Wait a few minutes, then try again.");
}

export function clientKey(request: Request): string {
  return (request.headers.get("x-forwarded-for")?.split(",")[0] ?? "local").trim().slice(0, 60);
}

type Handler<B> = (input: { body: B; request: Request; params: Record<string, string> }) => Promise<unknown>;
/** Next gives static routes no params at all. */
type RouteContext = { params: Promise<Record<string, string> | undefined> };

/** Wraps a JSON route: mode check, origin check, size limit, validation, error shape. */
export function route<S extends z.ZodType>(name: string, schema: S, handler: Handler<z.infer<S>>) {
  return async (request: Request, context: RouteContext): Promise<NextResponse> => {
    try {
      if (!isIntegration()) {
        throw new AppError(503, "DEMO_ONLY", "This server runs the guided example only. Test-network payouts aren’t set up here.");
      }
      let body: unknown = {};
      if (request.method !== "GET") {
        assertSameOrigin(request);
        const text = await request.text();
        if (text.length > 20_000) throw new AppError(400, "TOO_LARGE", "That request is too large.");
        try {
          body = text ? JSON.parse(text) : {};
        } catch {
          throw new AppError(400, "BAD_JSON", "That request couldn’t be read.");
        }
      }
      const parsed = schema.parse(body);
      const params = (await context.params) ?? {};
      for (const value of Object.values(params)) {
        if (!/^[0-9a-f-]{36}$/i.test(value)) throw new AppError(404, "NOT_FOUND", "We couldn’t find that.");
      }
      return json((await handler({ body: parsed, request, params })) ?? { ok: true });
    } catch (error) {
      return errorResponse(error, name);
    }
  };
}

export const Empty = z.object({}).strict();
export const Uuid = z.uuid();
