/** Header every stock-mutation request carries; backends replay the first outcome for a repeated key. */
export const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

/** A fresh idempotency key. Generate it once per user intent and reuse it on every retry of that intent. */
export function newMutationId(): string {
  return crypto.randomUUID();
}

/** HTTP statuses that will not change on retry: the request itself is wrong, so replaying it cannot help. */
const PERMANENT_REJECTION_STATUSES = new Set([400, 403, 404, 422]);

/** Statuses (or a missing status, meaning a network failure) worth retrying later, in order. */
export function isPermanentRejection(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" && PERMANENT_REJECTION_STATUSES.has(status);
}

/**
 * True when the request never got an HTTP answer: fetch rejected (TypeError) or was aborted or timed out.
 * The server may or may not have applied the mutation, so the only safe retry is one under the same key.
 */
export function isNetworkError(err: unknown): boolean {
  if (typeof (err as { status?: unknown } | null)?.status === "number") return false;
  if (err instanceof TypeError) return true;
  const name = (err as { name?: unknown } | null)?.name;
  return name === "AbortError" || name === "TimeoutError" || name === "NetworkError";
}
