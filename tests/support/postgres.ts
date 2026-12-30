import { existsSync } from "node:fs";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import postgres from "postgres";

const ROOT = path.resolve(import.meta.dirname, "../..");

/** A real Postgres server from npm, so nothing has to be installed first. */
export async function startPostgres(options: { port: number; dir: string; persistent: boolean }) {
  const databaseDir = path.join(options.dir, `pg-${options.port}`);
  const fresh = !existsSync(path.join(databaseDir, "PG_VERSION"));
  if (!options.persistent && !fresh) await rm(databaseDir, { recursive: true, force: true });
  const server = new EmbeddedPostgres({
    databaseDir,
    user: "postgres",
    password: "postgres",
    port: options.port,
    persistent: options.persistent,
    createPostgresUser: process.getuid?.() === 0,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
    onError: () => {},
  });
  if (fresh || !options.persistent) await server.initialise();
  await server.start();
  if (fresh || !options.persistent) await server.createDatabase("spendable");
  const url = `postgresql://postgres:postgres@127.0.0.1:${options.port}/spendable`;
  await migrate(url, { local: true });
  return { url, stop: () => server.stop() };
}

/** Applies supabase/migrations in order, once each. `local` adds the auth stand-in first. */
export async function migrate(url: string, options: { local: boolean }): Promise<string[]> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const applied: string[] = [];
  try {
    if (options.local) await sql.unsafe(await readFile(path.join(ROOT, "supabase/local/00_auth_shim.sql"), "utf8"));
    await sql`create schema if not exists spendable_internal`;
    await sql`create table if not exists spendable_internal.migrations (name text primary key, at timestamptz not null default now())`;
    const folder = path.join(ROOT, "supabase/migrations");
    for (const name of (await readdir(folder)).filter((f) => f.endsWith(".sql")).sort()) {
      const [done] = await sql`select 1 from spendable_internal.migrations where name = ${name}`;
      if (done) continue;
      const text = await readFile(path.join(folder, name), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(text);
        await tx`insert into spendable_internal.migrations (name) values (${name})`;
      });
      applied.push(name);
    }
  } finally {
    await sql.end();
  }
  return applied;
}
