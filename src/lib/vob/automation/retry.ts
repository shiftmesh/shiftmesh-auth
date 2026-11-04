import { isOpaqueTransactionId } from "@/lib/vob/automation/idempotency";

/** Three payer attempts, then the case is handed to staff. */
export const PAYER_ATTEMPT_LIMIT = 3;

/** Delays before the second and third payer attempts. There is no delay after the last one. */
export const RETRY_BACKOFF_MS = [1000, 4000] as const;

export const EXHAUSTED_TIMEOUT_REASON = "Payer timed out after 3 attempts";

export function retryBackoffMs(completedRetryableAttempts: number) {
  if (
    completedRetryableAttempts < 1 ||
    completedRetryableAttempts >= PAYER_ATTEMPT_LIMIT
  ) {
    return null;
  }
  return RETRY_BACKOFF_MS[completedRetryableAttempts - 1] ?? null;
}

export function attemptTransactionId(base: string, attempt: number) {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > PAYER_ATTEMPT_LIMIT) {
    return null;
  }
  const transactionId = `${base}.${attempt}`;
  return isOpaqueTransactionId(transactionId) ? transactionId : null;
}

export function exhaustedReviewTransactionId(base: string) {
  const transactionId = `${base}.review`;
  return isOpaqueTransactionId(transactionId) ? transactionId : null;
}
