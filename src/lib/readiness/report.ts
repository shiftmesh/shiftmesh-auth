import { HIPAA_CERTIFICATION_CLAIMED, REAL_PAYER_OPERATIONS_ENABLED } from "@/lib/payer/gate";
import { runSyntheticScenarios, type SyntheticScenario } from "@/lib/readiness/synthetic";

export type ReadinessStatus = "passed" | "failed" | "missing_evidence" | "deployment_blocker";

export type ReadinessCheck = {
  id: string;
  title: string;
  status: ReadinessStatus;
  detail: string;
};

export type ReadinessEvidence = {
  businessAssociateAgreementRecorded: boolean;
  securityRiskAnalysisRecorded: boolean;
};

export type ReadinessReport = {
  decision: "no_go";
  hipaaCertificationClaimed: false;
  realPayerOperationsEnabled: false;
  activatesWorkers: false;
  appliesHostedMigration: false;
  connectsPayers: false;
  scenarios: readonly SyntheticScenario[];
  checks: readonly ReadinessCheck[];
};

export function buildReadinessReport(evidence: ReadinessEvidence): ReadinessReport {
  const scenarios = runSyntheticScenarios();
  const scenariosPassed = scenarios.every((scenario) => scenario.passed);
  const checks: ReadinessCheck[] = [
    {
      id: "synthetic_workflow",
      title: "Synthetic workflow scenarios",
      status: scenariosPassed ? "passed" : "failed",
      detail: scenariosPassed
        ? "Complete fictional cases advance, and missing or conflicting facts stop. A packet does not approve or submit."
        : "A synthetic scenario did not match the expected stop or completion.",
    },
    {
      id: "payer_gate",
      title: "Real payer operations",
      status: REAL_PAYER_OPERATIONS_ENABLED ? "failed" : "passed",
      detail: "The payer gate stays disabled. Passing checks does not open it.",
    },
    {
      id: "hipaa_claim",
      title: "HIPAA certification",
      status: HIPAA_CERTIFICATION_CLAIMED ? "failed" : "passed",
      detail: "This screen does not claim HIPAA certification or compliance.",
    },
    evidenceCheck(
      "business_associate_agreement",
      "Business associate agreement",
      evidence.businessAssociateAgreementRecorded,
    ),
    evidenceCheck(
      "security_risk_analysis",
      "Security risk analysis",
      evidence.securityRiskAnalysisRecorded,
    ),
    blocker("hosted_migration", "Hosted database migrations", "No hosted migration approval is recorded."),
    blocker("worker_identity", "Worker identity", "No reviewed worker identity is authorized, and no worker is scheduled."),
    blocker("credentials", "Payer credentials", "No credential approval is recorded."),
    blocker("payer_connection", "Live payer connection", "No payer connection approval is recorded."),
    blocker("phi_processing", "PHI processing", "No PHI processing approval is recorded."),
    blocker("deployment", "Deployment", "No deployment approval is recorded."),
  ];
  return {
    decision: "no_go",
    hipaaCertificationClaimed: false,
    realPayerOperationsEnabled: false,
    activatesWorkers: false,
    appliesHostedMigration: false,
    connectsPayers: false,
    scenarios,
    checks,
  };
}

function evidenceCheck(id: string, title: string, recorded: boolean): ReadinessCheck {
  return {
    id,
    title,
    status: recorded ? "passed" : "missing_evidence",
    detail: recorded
      ? "An administrator recorded this attestation. It is not a deployment approval."
      : "No attestation is recorded.",
  };
}

function blocker(id: string, title: string, detail: string): ReadinessCheck {
  return { id, title, status: "deployment_blocker", detail };
}
