import { REAL_PAYER_OPERATIONS_ENABLED } from "@/lib/payer/gate";
import { planWorkflow, type WorkflowFacts, type WorkflowStage } from "@/lib/workflow/plan";

export type ClaimedWorkflowJob = {
  jobId: string;
  stage: WorkflowStage;
  caseAnchor: string;
  leaseToken: string;
};

export type WorkflowFinishResult = {
  outcome: "settled" | "replay";
  state: string;
  nextJobId: string | null;
};

export type WorkflowWorkerGateway = {
  recoverExpired(organizationId: string): Promise<number>;
  claimNext(organizationId: string): Promise<ClaimedWorkflowJob | null>;
  finish(input: {
    organizationId: string;
    jobId: string;
    leaseToken: string;
    disposition: "completed" | "needs_review";
    outcomeCode: string;
    failureCategory: string | null;
    nextStage: WorkflowStage | null;
  }): Promise<WorkflowFinishResult>;
};

export type WorkflowExecution = {
  status: "idle" | "completed" | "needs_review";
  stage: WorkflowStage | null;
  nextStage: WorkflowStage | null;
  authorizesTreatment: false;
  submitsToPayer: false;
  recordsPayerDecision: false;
  realPayerOperationsEnabled: false;
};

export async function executeWorkflowOnce(input: {
  organizationId: string;
  facts: Omit<WorkflowFacts, "stage">;
  gateway: WorkflowWorkerGateway;
}): Promise<WorkflowExecution> {
  await input.gateway.recoverExpired(input.organizationId);
  const claimed = await input.gateway.claimNext(input.organizationId);
  if (!claimed) {
    return stopped("idle", null, null);
  }
  const plan = planWorkflow({ stage: claimed.stage, ...input.facts });
  await input.gateway.finish({
    organizationId: input.organizationId,
    jobId: claimed.jobId,
    leaseToken: claimed.leaseToken,
    disposition: plan.disposition,
    outcomeCode: plan.outcomeCode,
    failureCategory: plan.failureCategory,
    nextStage: plan.disposition === "completed" ? plan.nextStage : null,
  });
  return stopped(
    plan.disposition === "completed" ? "completed" : "needs_review",
    claimed.stage,
    plan.disposition === "completed" ? plan.nextStage : null,
  );
}

function stopped(
  status: WorkflowExecution["status"],
  stage: WorkflowStage | null,
  nextStage: WorkflowStage | null,
): WorkflowExecution {
  return {
    status,
    stage,
    nextStage,
    authorizesTreatment: false,
    submitsToPayer: false,
    recordsPayerDecision: false,
    realPayerOperationsEnabled: REAL_PAYER_OPERATIONS_ENABLED,
  };
}
