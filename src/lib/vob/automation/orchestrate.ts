import { workerScopeAllows } from "@/lib/vob/automation/access";
import { isOpaqueTransactionId } from "@/lib/vob/automation/idempotency";
import { mapSimulatedResponse } from "@/lib/vob/automation/map-response";
import { classifyEligibilityResponse } from "@/lib/vob/automation/rules";
import {
  assertSessionIdentity,
  ELIGIBILITY_WORKER_ROLE,
} from "@/lib/vob/automation/session";
import type { RuntimeSession } from "@/lib/vob/automation/session";
import { inquireSimulatedPayer } from "@/lib/vob/automation/simulated-payer";
import type { AutomationDecision, EligibilityInquiry } from "@/lib/vob/automation/types";
import { SIMULATED_PAYER_ADAPTER } from "@/lib/vob/automation/types";

/** An eligibility result does not authorize billing or prior authorization. */
export const AUTOMATION_AUTHORIZES_BILLING = false;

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
 * Takes ownership of a runtime session. The simulated payer, mapper, and rules
 * choose the function arguments. The session then assumes eligibility_worker,
 * calls apply_automated_eligibility, resets the role, and closes the connection.
 * It does not use a staff JWT or the signed-in eligibility RPC.
 */
export async function runAutomatedEligibility(input: {
  session: RuntimeSession;
  inquiry: EligibilityInquiry;
  receivedAt: string;
}): Promise<AutomationRun> {
  const plan = planAutomatedEligibility({
    inquiry: input.inquiry,
    receivedAt: input.receivedAt,
    boundOrganizationId: input.session.organizationId,
  });
  if (plan.status !== "ready") {
    try {
      return runFromPlan(plan);
    } finally {
      await input.session.close();
    }
  }

  let elevated = false;
  let result: AutomationRun | undefined;
  let failure: unknown;
  try {
    await assertSessionIdentity(input.session, {
      sessionUser: input.session.runtimeRole,
      currentUser: input.session.runtimeRole,
    });
    await input.session.query("SET ROLE eligibility_worker");
    elevated = true;
    await assertSessionIdentity(input.session, {
      sessionUser: input.session.runtimeRole,
      currentUser: ELIGIBILITY_WORKER_ROLE,
    });
    const { rows } = await input.session.query(
      APPLY_AUTOMATED_ELIGIBILITY,
      applyParameters(plan.apply),
    );
    const outcome = rows[0]?.outcome;
    if (
      outcome !== "accepted" &&
      outcome !== "retryable" &&
      outcome !== "human_review" &&
      outcome !== "replay"
    ) {
      throw new Error("Automated eligibility returned an unexpected outcome");
    }
    result = runFromOutcome(outcome, plan.decision);
  } catch (error) {
    if (isSqlState(error, "23505")) {
      result = {
        status: "conflict",
        authorizesBilling: AUTOMATION_AUTHORIZES_BILLING,
        eligibilityStatus: null,
        checklist: null,
        refusal: null,
        decision: plan.decision,
      };
    } else {
      failure = error;
    }
  } finally {
    let cleanup: unknown;
    try {
      if (elevated && !input.session.closed) {
        await input.session.query("RESET ROLE");
        await assertSessionIdentity(input.session, {
          sessionUser: input.session.runtimeRole,
          currentUser: input.session.runtimeRole,
        });
      }
    } catch (error) {
      cleanup = error;
    }
    try {
      await input.session.close();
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
  if (!result) {
    throw new Error("Automated eligibility did not finish");
  }
  return result;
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
