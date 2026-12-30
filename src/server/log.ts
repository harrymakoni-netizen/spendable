/**
 * Structured logs that never carry secrets or personal details. Anything that
 * looks like a token, key, email, address or link secret is masked, whatever
 * field it arrives in.
 */
const RULES: [RegExp, string][] = [
  [/vbd_(test|live)_[A-Za-z0-9_-]+/g, "[api-key]"],
  [/Bearer\s+\S+/gi, "Bearer [token]"],
  [/\/claim\/(?!open\b)[A-Za-z0-9_-]{16,}/g, "/claim/[link]"],
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]"],
  [/postgres(ql)?:\/\/\S+/gi, "[database-url]"],
  [/\b0x[0-9a-fA-F]{40}\b/g, "[address]"],
  [/\b\d{12,19}\b/g, "[number]"],
  [/\b[A-Za-z0-9_-]{43}\b/g, "[secret]"],
];

export function redact(text: string): string {
  return RULES.reduce((value, [pattern, mask]) => value.replace(pattern, mask), text);
}

export function log(level: "info" | "warn" | "error", event: string, detail: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, event, at: new Date().toISOString(), ...detail }, (_key, value: unknown) => {
    if (typeof value === "bigint") return value.toString();
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    return value;
  });
  // eslint-disable-next-line no-console -- the one place that writes logs
  console[level](redact(line));
}
