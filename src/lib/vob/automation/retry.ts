import { isOpaqueTransactionId } from "@/lib/vob/automation/idempotency";
import { recordStaffReview, runAutomatedEligibility } from "@/lib/vob/automation/orchestrate";
import type { AutomationRun } from "@/lib/vob/automation/orchestrate";
import type { RuntimeSession } from "@/lib/vob/automation/session";
import type { EligibilityInquiry } from "@/lib/vob/automation/types";

/** Three payer attempts, then the case is handed to staff. */
export const PAYER_ATTEMPT_LIMIT = 3;

/** Delays before the second and third payer attempts. There is no delay after the last one. */
export const RETRY_BACKOFF_MS = [1000, 4000] as const;

export const EXHAUSTED_TIMEOUT_REASON = "Payer timed out after 3 attempts";

export type SettledAutomation = AutomationRun & {
  attempts: number;
  escalated: boolean;
};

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

/**
 * Retries a simulated timeout with a new transaction id and a new connection.
 * A repeated id after a lost response replays the committed attempt.
 * After the attempt limit, one human-review row is recorded for the exception queue.
 */
export async function runAutomatedEligibilityWithRetry(input: {
  openSession: () => Promise<RuntimeSession>;
  inquiry: EligibilityInquiry;
  receivedAt: string;
  sleep?: (delayMs: number) => Promise<void>;
}): Promise<SettledAutomation> {
  const sleep = input.sleep ?? ((delayMs: number) => new Promise((resolve) => setTimeout(resolve, delayMs)));
  for (let attempt = 1; attempt <= PAYER_ATTEMPT_LIMIT; attempt += 1) {
    const transactionId = attemptTransactionId(input.inquiry.transactionId, attempt);
    if (!transactionId) {
      throw new Error("Eligibility transaction id cannot be retried");
    }
    const session = await input.openSession();
    const result = await runAutomatedEligibility({
      session,
      inquiry: { ...input.inquiry, transactionId },
      receivedAt: input.receivedAt,
    });
    const retryable =
      result.status === "retryable" ||
      (result.status === "replay" && result.decision?.outcome === "retryable");
    if (!retryable) {
      return { ...result, attempts: attempt, escalated: false };
    }
    const delayMs = retryBackoffMs(attempt);
    if (delayMs !== null) {
      await sleep(delayMs);
      continue;
    }
    return recordExhaustedTimeout(input, attempt);
  }
  throw new Error("Eligibility retry did not settle");
}

async function recordExhaustedTimeout(
  input: {
    openSession: () => Promise<RuntimeSession>;
    inquiry: EligibilityInquiry;
    receivedAt: string;
  },
  attempts: number,
): Promise<SettledAutomation> {
  const transactionId = exhaustedReviewTransactionId(input.inquiry.transactionId);
  if (!transactionId) {
    throw new Error("Eligibility transaction id cannot be retried");
  }
  const session = await input.openSession();
  const result = await recordStaffReview({
    session,
    inquiry: input.inquiry,
    receivedAt: input.receivedAt,
    transactionId,
    reason: EXHAUSTED_TIMEOUT_REASON,
  });
  return { ...result, attempts, escalated: true };
}
