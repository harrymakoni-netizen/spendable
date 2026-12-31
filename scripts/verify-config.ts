/** Checks every setting and service on its own. Sends nothing, and never prints a value. */
import { checkServices, checkSettings, type Check } from "../src/config/checks";
import { loadLocalEnv } from "./lib";

loadLocalEnv();
const MARK: Record<Check["state"], string> = { ok: "ok     ", missing: "MISSING", wrong: "WRONG  ", failed: "FAILED ", skipped: "skipped" };
const print = (title: string, checks: Check[]) => {
  console.info(`\n${title}`);
  for (const c of checks) console.info(`  ${MARK[c.state]}  ${c.name}: ${c.note}`);
};
const settings = checkSettings(process.env);
const services = await checkServices(process.env);
print("Settings", settings);
print("Services", services);
const bad = [...settings, ...services].filter((c) => c.state === "wrong" || c.state === "failed");
console.info(bad.length ? `\n${bad.length} to fix.` : "\nNothing is wrong. Anything marked MISSING only matters if you want that part.");
process.exit(bad.length ? 1 : 0);
