import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { planWorkflow } from "@/lib/workflow/plan";
import {
  WORKFLOW_RULE_VERSION,
  WORKFLOW_STAGES,
  evaluateWorkflowRule,
  transitionAllowed,
} from "@/lib/workflow/rules";

describe("workflow rule contract", () => {
  it("keeps execution and recovery on one version and never payer-verifies administrator facts", () => {
    for (const stage of WORKFLOW_STAGES) {
      const rule = evaluateWorkflowRule({
        stage,
        eligibility: "verified",
        documentation: stage === "eligibility_verification" ? null : "ready",
        reauthorizationRecorded: stage === "reauthorization" || stage === "authorization_monitoring",
        correctionKind: "eligibility_corrected",
      });
      assert.equal(rule.ruleVersion, WORKFLOW_RULE_VERSION);
      assert.equal(rule.payerVerified, false);
      assert.equal(rule.recoveryMode, "human_required");
      assert.equal(rule.blockCategory, null);
    }
    assert.equal(
      evaluateWorkflowRule({
        stage: "pa_requirement",
        eligibility: "verified",
        documentation: null,
        reauthorizationRecorded: false,
        correctionKind: "transient_cleared",
      }).recoveryMode,
      "automated",
    );
    assert.equal(
      evaluateWorkflowRule({
        stage: "documentation_check",
        eligibility: "verified",
        documentation: "ready",
        reauthorizationRecorded: false,
        correctionKind: null,
      }).recoveryMode,
      "not_recoverable",
    );
  });

  it("matches the planner and rejects a skipped stage", () => {
    const facts = {
      stage: "packet_preparation" as const,
      eligibility: "verified" as const,
      documentation: "ready" as const,
      reauthorizationRecorded: false,
    };
    const plan = planWorkflow(facts);
    const rule = evaluateWorkflowRule(facts);
    assert.equal(plan.outcomeCode, rule.outcomeCode);
    assert.equal(plan.nextStage, rule.nextStage);
    assert.equal(plan.failureCategory, rule.blockCategory);
    assert.equal(plan.authorizesTreatment, false);
    assert.equal(transitionAllowed("eligibility_verification", "eligibility_verified", "documentation_check"), false);
    assert.equal(transitionAllowed("eligibility_verification", "eligibility_verified", "pa_requirement"), true);
    assert.equal(
      evaluateWorkflowRule({
        stage: "eligibility_verification",
        eligibility: "outdated",
        documentation: "ready",
        reauthorizationRecorded: true,
      }).blockCategory,
      "outdated_eligibility",
    );
  });
});
