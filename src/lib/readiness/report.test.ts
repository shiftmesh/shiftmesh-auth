import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildReadinessReport } from "@/lib/readiness/report";
import { runSyntheticScenarios } from "@/lib/readiness/synthetic";

describe("nonproduction readiness", () => {
  it("advances a complete synthetic case and stops unsafe facts", () => {
    const scenarios = runSyntheticScenarios();
    const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]));
    assert.equal(byId.get("synthetic_complete_case")?.passed, true);
    assert.equal(byId.get("synthetic_complete_case")?.stagesCompleted, 6);
    assert.equal(byId.get("synthetic_missing_eligibility")?.passed, true);
    assert.equal(byId.get("synthetic_conflicting_eligibility")?.passed, true);
    assert.equal(byId.get("synthetic_outdated_eligibility")?.passed, true);
    assert.equal(byId.get("synthetic_missing_documentation")?.stoppedAt, "pa_requirement");
  });

  it("stays NO-GO when synthetic checks pass and evidence is missing", () => {
    const report = buildReadinessReport({
      businessAssociateAgreementRecorded: false,
      securityRiskAnalysisRecorded: false,
    });
    assert.equal(report.decision, "no_go");
    assert.equal(report.hipaaCertificationClaimed, false);
    assert.equal(report.realPayerOperationsEnabled, false);
    assert.equal(report.activatesWorkers, false);
    assert.equal(report.appliesHostedMigration, false);
    assert.equal(report.connectsPayers, false);
    assert.equal(report.checks.find((check) => check.id === "synthetic_workflow")?.status, "passed");
    assert.equal(report.checks.find((check) => check.id === "hosted_migration")?.status, "deployment_blocker");
    assert.equal(report.checks.find((check) => check.id === "worker_identity")?.status, "deployment_blocker");
    assert.equal(report.checks.find((check) => check.id === "business_associate_agreement")?.status, "missing_evidence");
    assert.equal(report.checks.find((check) => check.id === "security_risk_analysis")?.status, "missing_evidence");
  });

  it("does not turn recorded attestations into a go decision", () => {
    const report = buildReadinessReport({
      businessAssociateAgreementRecorded: true,
      securityRiskAnalysisRecorded: true,
    });
    assert.equal(report.decision, "no_go");
    assert.equal(report.checks.find((check) => check.id === "business_associate_agreement")?.status, "passed");
    assert.equal(report.checks.find((check) => check.id === "deployment")?.status, "deployment_blocker");
    assert.equal(report.activatesWorkers, false);
    assert.equal(report.connectsPayers, false);
  });
});
