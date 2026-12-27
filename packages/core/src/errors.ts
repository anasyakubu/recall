export class AppError extends Error {
  override name = 'AppError';
  constructor(readonly status: number, readonly code: string, message: string, readonly fields?: Record<string, string>) { super(message); }
}
export const notFound = (what: string) => new AppError(404, 'not_found', `That ${what} does not exist or was deleted.`);

/** A failure the user should see on a job or a material. */
export class JobError extends Error {
  override name = 'JobError';
  constructor(readonly code: string, message: string, readonly retryable = false) { super(message); }
}
/** The worker ran out of time. Saved sections stay saved, and the job goes back on the queue. */
export class ContinueLater extends Error { override name = 'ContinueLater'; }
