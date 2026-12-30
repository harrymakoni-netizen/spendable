/** An expected problem with a message that is safe and useful to show. */
export class AppError extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 422 | 429 | 502 | 503,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = () => new AppError(404, "NOT_FOUND", "We couldn’t find that, or you don’t have access to it.");
