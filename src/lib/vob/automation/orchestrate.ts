import { workerScopeAllows } from "@/lib/vob/automation/access";
import { isOpaqueTransactionId } from "@/lib/vob/automation/idempotency";
import { mapSimulatedResponse } from "@/lib/vob/automation/map-response";
import { classifyEligibilityResponse } from "@/lib/vob/automation/rules";
import {
  assertSessionIdentity,
  ELIGIBILITY_WORKER_ROLE,
} from "@/lib/vob/automation/session";
import type { RuntimeSession } from "@/lib/vob/automation/session";
import {
  attemptTransactionId,
  exhaustedReviewTransactionId,
  EXHAUSTED_TIMEOUT_REASON,
  PAYER_ATTEMPT_LIMIT,
  retryBackoffMs,
} from "@/lib/vob/automation/retry";
import { inquireSimulatedPayer } from "@/lib/vob/automation/simulated-payer";
import type { AutomationDecision, EligibilityInquiry } from "@/lib/vob/automation/types";
import { SIMULATED_PAYER_ADAPTER } from "@/lib/vob/automation/types";

/** An eligibility result does not authorize billing or prior authorization. */
export const AUTOMATION_AUTHORIZES_BILLING = false;

/**
 * Internal gate for one database attempt. Application code must call
 * runAutomatedEligibilityWithRetry so a timeout cannot skip the retry limit.
 */
export const AUTOMATION_ATTEMPT_TOKEN = Symbol("shiftmesh.eligibility.attempt");

const UUID_TEXT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const APPLY_AUTOMATED_ELIGIBILITY = `
select public.apply_automated_eligibility(
  $1::uuid,
  $2::uuid,
  $3,
  $4,
  $5,
  $6::timestamptz,
  $7,
  $8::public.eligibility_status,
  $9::date,
  $10::date,
  $11,
  $12,
  $13,
  $14
) as outcome
`;

export type AutomationRefusal =
  | "transaction_id"
  | "received_at"
  | "case_id"
  | "reason_length"
  | "eligibility_status";

export type ApplyArguments = {
  organizationId: string;
  vobCaseId: string;
  idempotencyKey: string;
  transactionId: string;
  adapter: typeof SIMULATED_PAYER_ADAPTER;
  receivedAt: string;
  outcome: "accepted" | "retryable" | "human_review";
  eligibilityStatus: "active" | "inactive" | null;
  effectiveOn: string | null;
  terminationOn: string | null;
  coverageStatusText: string | null;
  verificationSource: string | null;
  referenceNumber: string | null;
  reason: string;
};

export type AutomationPlan =
  | {
      status: "outside_worker_scope";
      authorizesBilling: typeof AUTOMATION_AUTHORIZES_BILLING;
    }
  | {
      status: "refused";
      reason: AutomationRefusal;
      authorizesBilling: typeof AUTOMATION_AUTHORIZES_BILLING;
    }
  | {
      status: "ready";
      decision: AutomationDecision;
      apply: ApplyArguments;
      authorizesBilling: typeof AUTOMATION_AUTHORIZES_BILLING;
    };

export type AutomationRunStatus =
  | "outside_worker_scope"
  | "refused"
  | "accepted"
  | "retryable"
  | "human_review"
  | "replay"
  | "conflict";

export type AutomationRun = {
  status: AutomationRunStatus;
  authorizesBilling: typeof AUTOMATION_AUTHORIZES_BILLING;
  eligibilityStatus: "active" | "inactive" | null;
  checklist: "complete" | null;
  refusal: AutomationRefusal | null;
  decision: AutomationDecision | null;
};

/**
 * Classifies one fictional inquiry for the runtime bound to a single organization.
 * A different organization never reaches the simulated payer.
 */
export function planAutomatedEligibility(input: {
  inquiry: EligibilityInquiry;
  receivedAt: string;
  boundOrganizationId: string;
}): AutomationPlan {
  if (!workerScopeAllows([input.boundOrganizationId], input.inquiry.organizationId).ok) {
    return { status: "outside_worker_scope", authorizesBilling: AUTOMATION_AUTHORIZES_BILLING };
  }
  if (!isUuid(input.inquiry.organizationId) || !isUuid(input.inquiry.vobCaseId)) {
    return {
      status: "refused",
      reason: "case_id",
      authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
    };
  }
  if (!isOpaqueTransactionId(input.inquiry.transactionId)) {
    return {
      status: "refused",
      reason: "transaction_id",
      authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
    };
  }
  if (input.receivedAt.trim().length === 0) {
    return {
      status: "refused",
      reason: "received_at",
      authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
    };
  }

  const response = inquireSimulatedPayer(input.inquiry, input.receivedAt);
  const decision = classifyEligibilityResponse(response, mapSimulatedResponse(response));
  if (decision.reason.trim().length === 0 || decision.reason.length > 200) {
    return {
      status: "refused",
      reason: "reason_length",
      authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
    };
  }
  const apply = applyFromDecision(input.inquiry, input.receivedAt, decision);
  if (!apply) {
    return {
      status: "refused",
      reason: "eligibility_status",
      authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
    };
  }
  return {
    status: "ready",
    decision,
    apply,
    authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
  };
}

/**
 * One database attempt. Only runAutomatedEligibilityWithRetry may pass the token.
 * The connection is closed when planning, the role change, the write, or the reset fails.
 */
export async function runAutomatedEligibilityAttempt(input: {
  session: RuntimeSession;
  inquiry: EligibilityInquiry;
  receivedAt: string;
  attemptToken: symbol;
}): Promise<AutomationRun> {
  if (input.attemptToken !== AUTOMATION_ATTEMPT_TOKEN) {
    try {
      throw new Error("Automated eligibility must use runAutomatedEligibilityWithRetry");
    } finally {
      if (!input.session.closed) {
        await input.session.close();
      }
    }
  }
  try {
    const plan = planAutomatedEligibility({
      inquiry: input.inquiry,
      receivedAt: input.receivedAt,
      boundOrganizationId: input.session.organizationId,
    });
    if (plan.status !== "ready") {
      return runFromPlan(plan);
    }
    return await withWorkerRole(input.session, async () => {
      try {
        return await applyPlannedDecision(input.session, plan.apply, plan.decision);
      } catch (error) {
        if (isSqlState(error, "23505")) {
          return conflictRun(plan.decision);
        }
        throw error;
      }
    });
  } finally {
    if (!input.session.closed) {
      await input.session.close();
    }
  }
}

export type SettledAutomation = AutomationRun & {
  attempts: number;
  escalated: boolean;
};

/**
 * Required entry point. A timeout is retried with a new connection and transaction
 * id. After the attempt limit, one human-review row is stored for staff.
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
    const result = await runAutomatedEligibilityAttempt({
      session,
      inquiry: { ...input.inquiry, transactionId },
      receivedAt: input.receivedAt,
      attemptToken: AUTOMATION_ATTEMPT_TOKEN,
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
    const reviewId = exhaustedReviewTransactionId(input.inquiry.transactionId);
    if (!reviewId) {
      throw new Error("Eligibility transaction id cannot be retried");
    }
    const reviewSession = await input.openSession();
    const review = await recordStaffReview({
      session: reviewSession,
      inquiry: input.inquiry,
      receivedAt: input.receivedAt,
      transactionId: reviewId,
      reason: EXHAUSTED_TIMEOUT_REASON,
    });
    return { ...review, attempts: attempt, escalated: true };
  }
  throw new Error("Eligibility retry did not settle");
}

/**
 * Records a human-review row with no eligibility columns.
 * Callers cannot use this to store active coverage or complete a case.
 */
async function recordStaffReview(input: {
  session: RuntimeSession;
  inquiry: EligibilityInquiry;
  receivedAt: string;
  transactionId: string;
  reason: string;
}): Promise<AutomationRun> {
  const decision: AutomationDecision = {
    outcome: "human_review",
    reason: input.reason,
    checklist: null,
    eligibility: null,
  };
  try {
    if (!workerScopeAllows([input.session.organizationId], input.inquiry.organizationId).ok) {
      return runFromPlan({
        status: "outside_worker_scope",
        authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
      });
    }
    if (
      !isUuid(input.inquiry.organizationId) ||
      !isUuid(input.inquiry.vobCaseId) ||
      !isOpaqueTransactionId(input.transactionId) ||
      input.receivedAt.trim().length === 0 ||
      input.reason.trim().length === 0 ||
      input.reason.length > 200
    ) {
      return runFromPlan({
        status: "refused",
        reason: "transaction_id",
        authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
      });
    }
    const apply: ApplyArguments = {
      organizationId: input.inquiry.organizationId,
      vobCaseId: input.inquiry.vobCaseId,
      idempotencyKey: input.transactionId,
      transactionId: input.transactionId,
      adapter: SIMULATED_PAYER_ADAPTER,
      receivedAt: input.receivedAt,
      outcome: "human_review",
      eligibilityStatus: null,
      effectiveOn: null,
      terminationOn: null,
      coverageStatusText: null,
      verificationSource: null,
      referenceNumber: null,
      reason: input.reason,
    };
    return await withWorkerRole(input.session, async () => {
      try {
        const result = await applyPlannedDecision(input.session, apply, decision);
        if (result.status !== "human_review" && result.status !== "replay") {
          throw new Error("Unresolved eligibility was not recorded for staff");
        }
        return result;
      } catch (error) {
        if (isSqlState(error, "23505")) {
          return conflictRun(decision);
        }
        throw error;
      }
    });
  } finally {
    if (!input.session.closed) {
      await input.session.close();
    }
  }
}

async function withWorkerRole<T>(session: RuntimeSession, work: () => Promise<T>): Promise<T> {
  let roleSwitchStarted = false;
  let failure: unknown;
  let value: T | undefined;
  try {
    await assertSessionIdentity(session, {
      sessionUser: session.runtimeRole,
      currentUser: session.runtimeRole,
    });
    roleSwitchStarted = true;
    await session.query("SET ROLE eligibility_worker");
    await assertSessionIdentity(session, {
      sessionUser: session.runtimeRole,
      currentUser: ELIGIBILITY_WORKER_ROLE,
    });
    value = await work();
  } catch (error) {
    failure = error;
  } finally {
    let cleanup: unknown;
    try {
      if (roleSwitchStarted && !session.closed) {
        await session.query("RESET ROLE");
        await assertSessionIdentity(session, {
          sessionUser: session.runtimeRole,
          currentUser: session.runtimeRole,
        });
      }
    } catch (error) {
      cleanup = error;
    }
    try {
      await session.close();
    } catch (error) {
      cleanup ??= error;
    }
    if (cleanup && !failure) {
      failure = cleanup;
    }
  }
  if (failure) {
    throw failure;
  }
  if (value === undefined) {
    throw new Error("Automated eligibility did not finish");
  }
  return value;
}

async function applyPlannedDecision(
  session: RuntimeSession,
  apply: ApplyArguments,
  decision: AutomationDecision,
) {
  const { rows } = await session.query(APPLY_AUTOMATED_ELIGIBILITY, applyParameters(apply));
  const outcome = rows[0]?.outcome;
  if (
    outcome !== "accepted" &&
    outcome !== "retryable" &&
    outcome !== "human_review" &&
    outcome !== "replay"
  ) {
    throw new Error("Automated eligibility returned an unexpected outcome");
  }
  return runFromOutcome(outcome, decision);
}

function conflictRun(decision: AutomationDecision): AutomationRun {
  return {
    status: "conflict",
    authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
    eligibilityStatus: null,
    checklist: null,
    refusal: null,
    decision,
  };
}

function runFromPlan(plan: Exclude<AutomationPlan, { status: "ready" }>): AutomationRun {
  if (plan.status === "outside_worker_scope") {
    return {
      status: "outside_worker_scope",
      authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
      eligibilityStatus: null,
      checklist: null,
      refusal: null,
      decision: null,
    };
  }
  return {
    status: "refused",
    authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
    eligibilityStatus: null,
    checklist: null,
    refusal: plan.reason,
    decision: null,
  };
}

function runFromOutcome(
  outcome: "accepted" | "retryable" | "human_review" | "replay",
  decision: AutomationDecision,
): AutomationRun {
  if (outcome === "replay") {
    return {
      status: "replay",
      authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
      eligibilityStatus: null,
      checklist: null,
      refusal: null,
      decision,
    };
  }
  const accepted = outcome === "accepted" ? decision.eligibility : null;
  const eligibilityStatus =
    accepted?.eligibilityStatus === "active" || accepted?.eligibilityStatus === "inactive"
      ? accepted.eligibilityStatus
      : null;
  return {
    status: outcome,
    authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
    eligibilityStatus,
    checklist: outcome === "accepted" ? "complete" : null,
    refusal: null,
    decision,
  };
}

function applyFromDecision(
  inquiry: EligibilityInquiry,
  receivedAt: string,
  decision: AutomationDecision,
): ApplyArguments | null {
  const shared: Omit<
    ApplyArguments,
    | "outcome"
    | "eligibilityStatus"
    | "effectiveOn"
    | "terminationOn"
    | "coverageStatusText"
    | "verificationSource"
    | "referenceNumber"
  > = {
    organizationId: inquiry.organizationId,
    vobCaseId: inquiry.vobCaseId,
    idempotencyKey: inquiry.transactionId,
    transactionId: inquiry.transactionId,
    adapter: SIMULATED_PAYER_ADAPTER,
    receivedAt,
    reason: decision.reason,
  };
  if (decision.outcome !== "accepted") {
    return {
      ...shared,
      outcome: decision.outcome,
      eligibilityStatus: null,
      effectiveOn: null,
      terminationOn: null,
      coverageStatusText: null,
      verificationSource: null,
      referenceNumber: null,
    };
  }

  const eligibility = decision.eligibility;
  if (
    !eligibility ||
    (eligibility.eligibilityStatus !== "active" && eligibility.eligibilityStatus !== "inactive") ||
    !eligibility.effectiveOn ||
    !eligibility.verificationSource
  ) {
    return null;
  }
  return {
    ...shared,
    outcome: "accepted",
    eligibilityStatus: eligibility.eligibilityStatus,
    effectiveOn: eligibility.effectiveOn,
    terminationOn: eligibility.terminationOn,
    coverageStatusText: eligibility.coverageStatusText,
    verificationSource: eligibility.verificationSource,
    referenceNumber: eligibility.referenceNumber,
  };
}

function applyParameters(apply: ApplyArguments) {
  return [
    apply.organizationId,
    apply.vobCaseId,
    apply.idempotencyKey,
    apply.transactionId,
    apply.adapter,
    apply.receivedAt,
    apply.outcome,
    apply.eligibilityStatus,
    apply.effectiveOn,
    apply.terminationOn,
    apply.coverageStatusText,
    apply.verificationSource,
    apply.referenceNumber,
    apply.reason,
  ];
}

function isUuid(value: string) {
  return UUID_TEXT.test(value);
}

function isSqlState(error: unknown, code: string) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}
