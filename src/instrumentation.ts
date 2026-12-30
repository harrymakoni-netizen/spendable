/** Checks the configuration once, when the server starts, so a bad setup stops here and not in someone’s payment. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { env } = await import("@/config/env");
  const config = env();
  console.info(JSON.stringify({ level: "info", event: "started", mode: config.SPENDABLE_MODE, environment: config.environment, mainnet: false }));
}
