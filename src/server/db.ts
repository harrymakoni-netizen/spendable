import "server-only";
import postgres, { type Sql, type TransactionSql } from "postgres";
import { env } from "@/config/env";

export type Tx = TransactionSql;
export type Db = Sql | TransactionSql;

const holder = globalThis as unknown as { __spendableSql?: Sql };

export function db(): Sql {
  if (!holder.__spendableSql) {
    const url = env().DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set.");
    holder.__spendableSql = postgres(url, {
      max: 8,
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false, // Works with Supabase’s transaction pooler.
      onnotice: () => {},
    });
  }
  return holder.__spendableSql;
}

/** Server work: state changes and cross-table checks. Bypasses row security as the table owner. */
export function transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return db().begin(work) as Promise<T>;
}

/** Reads on behalf of a person. Postgres row security decides what they get. */
export function asUser<T>(userId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db().begin(async (tx) => {
    const claims = JSON.stringify({ sub: userId, role: "authenticated" });
    await tx`select set_config('request.jwt.claim.sub', ${userId}, true), set_config('request.jwt.claims', ${claims}, true)`;
    await tx`set local role authenticated`;
    return work(tx);
  }) as Promise<T>;
}

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const e = error as { code?: string; constraint_name?: string } | null;
  return e?.code === "23505" && (!constraint || e.constraint_name === constraint);
}
