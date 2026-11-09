import { REAL_PAYER_OPERATIONS_ENABLED } from "@/lib/payer/gate";
import {
  evaluateWorkflowRule,
  type ReviewCategory,
  type WorkflowFacts,
  type WorkflowStage,
} from "@/lib/workflow/rules";

export {
  REVIEW_CATEGORIES,
  WORKFLOW_STAGES,
  type ReviewCategory,
  type WorkflowFacts,
  type WorkflowStage,
} from "@/lib/workflow/rules";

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

export function retryBackoffMs(attempt: number) {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt >= 3) return null;
  return 1000 * 2 ** (attempt - 1);
}

export function planWorkflow(facts: WorkflowFacts): WorkflowPlan {
  const rule = evaluateWorkflowRule(facts);
  return {
    disposition: rule.blockCategory ? "needs_review" : "completed",
    outcomeCode: rule.outcomeCode as WorkflowPlan["outcomeCode"],
    failureCategory: rule.blockCategory,
    nextStage: rule.nextStage,
    authorizesTreatment: false,
    submitsToPayer: false,
    recordsPayerDecision: false,
    realPayerOperationsEnabled: REAL_PAYER_OPERATIONS_ENABLED,
  };
}
