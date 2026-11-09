import {
  planWorkflow,
  type WorkflowFacts,
  type WorkflowStage,
} from "@/lib/workflow/plan";

export const RESUME_POSTURES = [
  "awaiting_evidence",
  "ready_for_reevaluation",
  "resumed",
  "still_blocked",
  "administratively_closed",
] as const;

export type ResumePosture = (typeof RESUME_POSTURES)[number];

export const CORRECTION_KINDS = [
  "eligibility_corrected",
  "conflict_resolved",
  "documentation_completed",
  "transient_cleared",
] as const;

export type CorrectionKind = (typeof CORRECTION_KINDS)[number];

const CLOSED_DECISIONS = new Set([
  "permanent",
  "retry_exhausted",
  "payer_denial",
  "medical_necessity",
  "clinical_judgment",
]);

export type ResumeCounts = {
  awaitingEvidence: number;
  readyForReevaluation: number;
  resumed: number;
  stillBlocked: number;
  administrativelyClosed: number;
};

const HUMAN_REQUIRED_CATEGORIES = new Set([
  "missing_eligibility",
  "conflicting_eligibility",
  "outdated_eligibility",
  "unverifiable",
  "missing_documentation",
  "permanent",
  "retry_exhausted",
]);

export function isHumanRequiredWorkflowException(row: {
  category: string;
  resumePosture: ResumePosture;
  resolution: string | null;
}) {
  return (
    HUMAN_REQUIRED_CATEGORIES.has(row.category) &&
    row.resolution !== "verified_evidence" &&
    row.resumePosture !== "resumed"
  );
}

export function summarizeWorkflowOperations(input: {
  exceptions: readonly {
    category: string;
    resumePosture: ResumePosture;
    resolution: string | null;
  }[];
  events: readonly { action: string }[];
}) {
  return {
    automated: input.events.filter((event) => event.action === "automated_recovery").length,
    blocked: input.events.filter((event) => event.action === "blocked_recovery").length,
    recovered: input.events.filter((event) => event.action === "health_recovered").length,
    humanRequired: input.exceptions.filter(isHumanRequiredWorkflowException).length,
  };
}

export function countResumePostures(
  rows: readonly {
    resumePosture: ResumePosture;
    resolution: string | null;
    evidenceVerified: boolean;
  }[],
): ResumeCounts {
  const counts: ResumeCounts = {
    awaitingEvidence: 0,
    readyForReevaluation: 0,
    resumed: 0,
    stillBlocked: 0,
    administrativelyClosed: 0,
  };
  for (const row of rows) {
    if (row.resolution === "verified_evidence" || row.resumePosture === "resumed") {
      counts.resumed += 1;
    } else if (row.resolution === "authorized" && !row.evidenceVerified) {
      counts.administrativelyClosed += 1;
    } else if (row.resumePosture === "awaiting_evidence") {
      counts.awaitingEvidence += 1;
    } else if (row.resumePosture === "ready_for_reevaluation") {
      counts.readyForReevaluation += 1;
    } else if (row.resumePosture === "still_blocked") {
      counts.stillBlocked += 1;
    }
  }
  return counts;
}

export function correctionReadiness(input: {
  state: string;
  failureCategory: string | null;
  stage: WorkflowStage;
  kind: CorrectionKind;
  eligibility: WorkflowFacts["eligibility"];
  documentation: WorkflowFacts["documentation"];
  reauthorizationRecorded: boolean;
}): "ready_for_reevaluation" | "still_blocked" | "not_resumable" {
  if (
    input.state === "failed" ||
    (input.failureCategory !== null && CLOSED_DECISIONS.has(input.failureCategory))
  ) {
    return "not_resumable";
  }
  if (input.state === "retry_wait" && input.failureCategory === "transient") {
    return input.kind === "transient_cleared" ? "ready_for_reevaluation" : "still_blocked";
  }
  if (input.state !== "needs_review" || !correctionMatches(input.kind, input.failureCategory)) {
    return input.state === "needs_review" ? "still_blocked" : "not_resumable";
  }
  const plan = planWorkflow({
    stage: input.stage,
    eligibility: input.eligibility,
    documentation: input.documentation,
    reauthorizationRecorded: input.reauthorizationRecorded,
  });
  if (
    plan.disposition !== "completed" ||
    plan.failureCategory !== null ||
    plan.authorizesTreatment !== false ||
    plan.submitsToPayer !== false ||
    plan.recordsPayerDecision !== false
  ) {
    return "still_blocked";
  }
  return "ready_for_reevaluation";
}

function correctionMatches(kind: CorrectionKind, category: string | null) {
  if (kind === "eligibility_corrected") {
    return (
      category === "missing_eligibility" ||
      category === "outdated_eligibility" ||
      category === "unverifiable"
    );
  }
  if (kind === "conflict_resolved") return category === "conflicting_eligibility";
  if (kind === "documentation_completed") return category === "missing_documentation";
  return false;
}
