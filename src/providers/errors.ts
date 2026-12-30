export class ProviderError extends Error {
  constructor(
    public readonly provider: "circle" | "vibed" | "base" | "solana" | "supabase",
    public readonly code: string,
    message: string,
    /** True when asking again later is safe and useful. */
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
