/** Applies supabase/migrations to DATABASE_URL. For a Supabase project you can also use `supabase db push`. */
import { migrate } from "../tests/support/postgres";
import { loadLocalEnv, stop } from "./lib";

loadLocalEnv();
const url = process.env.DATABASE_URL ?? stop("Set DATABASE_URL in .env.local first.");
const applied = await migrate(url, { local: false });
console.info(applied.length ? `Applied:\n  ${applied.join("\n  ")}` : "Already up to date.");
