import { REAL_PAYER_OPERATIONS_ENABLED } from "@/lib/payer/gate";

export const WORKFLOW_STAGES = [
  "eligibility_verification",
  "pa_requirement",
  "documentation_check",
  "packet_preparation",
  "authorization_monitoring",
  "reauthorization",
] as const;

export type WorkflowStage = (typeof WORKFLOW_STAGES)[number];

export const REVIEW_CATEGORIES = [
  "missing_eligibility",
  "conflicting_eligibility",
  "outdated_eligibility",
  "unverifiable",
  "missing_documentation",
] as const;

export type ReviewCategory = (typeof REVIEW_CATEGORIES)[number];

export type WorkflowFacts = {
  stage: WorkflowStage;
  eligibility: "verified" | "missing" | "conflicting" | "outdated" | "unverifiable" | null;
  documentation: "ready" | "missing" | "conflicting" | null;
  reauthorizationRecorded: boolean;
};

export type WorkflowPlan = {
  disposition: "completed" | "needs_review";
  outcomeCode:
    | "eligibility_verified"
    | "requirement_recorded"
    | "documentation_ready"
    | "packet_prepared"
    | "monitored"
    | "reauthorization_prepared";
  failureCategory: ReviewCategory | null;
  nextStage: WorkflowStage | null;
  authorizesTreatment: false;
  submitsToPayer: false;
  recordsPayerDecision: false;
  realPayerOperationsEnabled: false;
};

const STAGE_OUTCOME = {
  eligibility_verification: "eligibility_verified",
  pa_requirement: "requirement_recorded",
  documentation_check: "documentation_ready",
  packet_preparation: "packet_prepared",
  authorization_monitoring: "monitored",
  reauthorization: "reauthorization_prepared",
} as const;

const NEXT_STAGE: Record<WorkflowStage, WorkflowStage | null> = {
  eligibility_verification: "pa_requirement",
  pa_requirement: "documentation_check",
  documentation_check: "packet_preparation",
  packet_preparation: "authorization_monitoring",
  authorization_monitoring: "reauthorization",
  reauthorization: null,
};

export function retryBackoffMs(attempt: number) {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt >= 3) return null;
  return 1000 * 2 ** (attempt - 1);
}

export function planWorkflow(facts: WorkflowFacts): WorkflowPlan {
  const blocked = reviewBlock(facts);
  return {
    disposition: blocked ? "needs_review" : "completed",
    outcomeCode: STAGE_OUTCOME[facts.stage],
    failureCategory: blocked,
    nextStage: blocked ? null : nextStage(facts),
    authorizesTreatment: false,
    submitsToPayer: false,
    recordsPayerDecision: false,
    realPayerOperationsEnabled: REAL_PAYER_OPERATIONS_ENABLED,
  };
}

function reviewBlock(facts: WorkflowFacts): ReviewCategory | null {
  if (facts.eligibility === "missing") return "missing_eligibility";
  if (facts.eligibility === "conflicting") return "conflicting_eligibility";
  if (facts.eligibility === "outdated") return "outdated_eligibility";
  if (facts.eligibility === "unverifiable" || facts.eligibility === null) return "unverifiable";
  if (facts.stage === "eligibility_verification") return null;
  if (facts.documentation === "missing" || facts.documentation === "conflicting") {
    return "missing_documentation";
  }
  if (
    (facts.stage === "documentation_check" ||
      facts.stage === "packet_preparation" ||
      facts.stage === "reauthorization") &&
    facts.documentation !== "ready"
  ) {
    return "missing_documentation";
  }
  if (facts.stage === "reauthorization" && !facts.reauthorizationRecorded) return "unverifiable";
  return null;
}

function nextStage(facts: WorkflowFacts) {
  if (facts.stage === "authorization_monitoring" && !facts.reauthorizationRecorded) return null;
  return NEXT_STAGE[facts.stage];
}
