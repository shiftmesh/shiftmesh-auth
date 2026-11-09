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

export const WORKFLOW_RULE_VERSION = "2026-11-08.1";

export const STAGE_CONTRACT: Record<WorkflowStage, { outcome: string; next: WorkflowStage | null }> = {
  eligibility_verification: { outcome: "eligibility_verified", next: "pa_requirement" },
  pa_requirement: { outcome: "requirement_recorded", next: "documentation_check" },
  documentation_check: { outcome: "documentation_ready", next: "packet_preparation" },
  packet_preparation: { outcome: "packet_prepared", next: "authorization_monitoring" },
  authorization_monitoring: { outcome: "monitored", next: "reauthorization" },
  reauthorization: { outcome: "reauthorization_prepared", next: null },
};

const EVIDENCE_KINDS = new Set([
  "eligibility_corrected",
  "conflict_resolved",
  "documentation_completed",
]);

export type RecoveryMode = "automated" | "human_required" | "not_recoverable";

export type WorkflowRule = {
  ruleVersion: typeof WORKFLOW_RULE_VERSION;
  blockCategory: ReviewCategory | null;
  outcomeCode: string;
  nextStage: WorkflowStage | null;
  recoveryMode: RecoveryMode;
  payerVerified: false;
};

export function reviewBlock(facts: WorkflowFacts): ReviewCategory | null {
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

export function evaluateWorkflowRule(
  facts: WorkflowFacts & { correctionKind?: string | null },
): WorkflowRule {
  if (!WORKFLOW_STAGES.includes(facts.stage)) {
    throw new Error("workflow stage is not in the rule contract");
  }
  const contract = STAGE_CONTRACT[facts.stage];
  const blockCategory = reviewBlock(facts);
  let nextStage = contract.next;
  if (facts.stage === "authorization_monitoring" && !facts.reauthorizationRecorded) nextStage = null;
  if (blockCategory) nextStage = null;
  const kind = facts.correctionKind ?? null;
  const recoveryMode: RecoveryMode =
    kind === "transient_cleared"
      ? "automated"
      : kind !== null && EVIDENCE_KINDS.has(kind)
        ? "human_required"
        : "not_recoverable";
  return {
    ruleVersion: WORKFLOW_RULE_VERSION,
    blockCategory,
    outcomeCode: contract.outcome,
    nextStage,
    recoveryMode,
    payerVerified: false,
  };
}

export function transitionAllowed(stage: string, outcome: string, nextStage: string | null) {
  if (!WORKFLOW_STAGES.includes(stage as WorkflowStage)) return false;
  const contract = STAGE_CONTRACT[stage as WorkflowStage];
  if (outcome !== contract.outcome) return false;
  if (stage === "authorization_monitoring") return nextStage === contract.next || nextStage === null;
  return nextStage === contract.next;
}
