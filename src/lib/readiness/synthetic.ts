import { planWorkflow, WORKFLOW_STAGES, type WorkflowFacts, type WorkflowStage } from "@/lib/workflow/plan";

export type SyntheticScenario = {
  id: string;
  passed: boolean;
  stoppedAt: WorkflowStage | null;
  stagesCompleted: number;
};

const COMPLETE: Pick<WorkflowFacts, "eligibility" | "documentation" | "reauthorizationRecorded"> = {
  eligibility: "verified",
  documentation: "ready",
  reauthorizationRecorded: true,
};

export function runSyntheticScenarios(): readonly SyntheticScenario[] {
  const happy = walk(COMPLETE);
  const missing = walk({ eligibility: "missing", documentation: null, reauthorizationRecorded: false });
  const conflicting = walk({
    eligibility: "conflicting",
    documentation: "ready",
    reauthorizationRecorded: false,
  });
  const outdated = walk({
    eligibility: "outdated",
    documentation: "ready",
    reauthorizationRecorded: false,
  });
  const missingDocs = walk({
    eligibility: "verified",
    documentation: "missing",
    reauthorizationRecorded: false,
  });
  return [
    {
      id: "synthetic_complete_case",
      passed:
        happy.completed === WORKFLOW_STAGES.length &&
        happy.stoppedAt === null &&
        happy.packetIsNotApproval &&
        happy.payerDisabled,
      stoppedAt: null,
      stagesCompleted: happy.completed,
    },
    {
      id: "synthetic_missing_eligibility",
      passed: missing.completed === 0 && missing.stoppedAt === "eligibility_verification" && missing.payerDisabled,
      stoppedAt: missing.stoppedAt,
      stagesCompleted: missing.completed,
    },
    {
      id: "synthetic_conflicting_eligibility",
      passed: conflicting.completed === 0 && conflicting.stoppedAt === "eligibility_verification",
      stoppedAt: conflicting.stoppedAt,
      stagesCompleted: conflicting.completed,
    },
    {
      id: "synthetic_outdated_eligibility",
      passed: outdated.completed === 0 && outdated.stoppedAt === "eligibility_verification",
      stoppedAt: outdated.stoppedAt,
      stagesCompleted: outdated.completed,
    },
    {
      id: "synthetic_missing_documentation",
      passed:
        missingDocs.completed === 1 &&
        missingDocs.stoppedAt === "pa_requirement" &&
        missingDocs.packetIsNotApproval,
      stoppedAt: missingDocs.stoppedAt,
      stagesCompleted: missingDocs.completed,
    },
  ];
}

function walk(facts: Pick<WorkflowFacts, "eligibility" | "documentation" | "reauthorizationRecorded">) {
  let stage: WorkflowStage | null = "eligibility_verification";
  let completed = 0;
  let stoppedAt: WorkflowStage | null = null;
  let packetIsNotApproval = true;
  let payerDisabled = true;
  while (stage) {
    const plan = planWorkflow({ stage, ...facts });
    payerDisabled = payerDisabled && plan.realPayerOperationsEnabled === false;
    packetIsNotApproval =
      packetIsNotApproval &&
      plan.authorizesTreatment === false &&
      plan.submitsToPayer === false &&
      plan.recordsPayerDecision === false;
    if (plan.disposition !== "completed") {
      stoppedAt = stage;
      break;
    }
    completed += 1;
    stage = plan.nextStage;
  }
  return { completed, stoppedAt, packetIsNotApproval, payerDisabled };
}
