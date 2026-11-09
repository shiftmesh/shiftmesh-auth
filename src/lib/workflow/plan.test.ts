import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { evaluatePayerGate, PAYER_CONFIGURATION_GATES } from "@/lib/payer/gate";
import { planWorkflow, retryBackoffMs, type WorkflowFacts } from "@/lib/workflow/plan";

const ORG = "00000000-0000-4000-8000-0000000000a1";

function facts(overrides: Partial<WorkflowFacts> = {}): WorkflowFacts {
  return {
    stage: "eligibility_verification",
    eligibility: "verified",
    documentation: null,
    reauthorizationRecorded: false,
    ...overrides,
  };
}

describe("workflow planning", () => {
  it("stops for missing or conflicting eligibility without a payer call", () => {
    for (const eligibility of ["missing", "conflicting", "outdated", "unverifiable"] as const) {
      const plan = planWorkflow(facts({ eligibility }));
      assert.equal(plan.disposition, "needs_review");
      assert.equal(plan.nextStage, null);
      assert.equal(plan.submitsToPayer, false);
      assert.equal(plan.authorizesTreatment, false);
      assert.equal(plan.recordsPayerDecision, false);
      assert.equal(plan.realPayerOperationsEnabled, false);
    }
    assert.equal(planWorkflow(facts({ eligibility: "missing" })).failureCategory, "missing_eligibility");
    assert.equal(planWorkflow(facts({ eligibility: "conflicting" })).failureCategory, "conflicting_eligibility");
  });

  it("prepares a packet without treating it as approval or submission", () => {
    const plan = planWorkflow(
      facts({
        stage: "packet_preparation",
        eligibility: "verified",
        documentation: "ready",
      }),
    );
    assert.equal(plan.disposition, "completed");
    assert.equal(plan.outcomeCode, "packet_prepared");
    assert.equal(plan.nextStage, "authorization_monitoring");
    assert.equal(plan.authorizesTreatment, false);
    assert.equal(plan.submitsToPayer, false);
    assert.equal(plan.recordsPayerDecision, false);
  });

  it("holds packet preparation when documentation is missing", () => {
    const plan = planWorkflow(
      facts({
        stage: "packet_preparation",
        eligibility: "verified",
        documentation: "missing",
      }),
    );
    assert.equal(plan.disposition, "needs_review");
    assert.equal(plan.failureCategory, "missing_documentation");
    assert.equal(plan.submitsToPayer, false);
  });

  it("bounds transient retry backoff and stops after three attempts", () => {
    assert.equal(retryBackoffMs(1), 1000);
    assert.equal(retryBackoffMs(2), 2000);
    assert.equal(retryBackoffMs(3), null);
    assert.equal(retryBackoffMs(0), null);
  });

  it("keeps real payer operations disabled", () => {
    const configuration = Object.fromEntries(PAYER_CONFIGURATION_GATES.map((gate) => [gate, true]));
    const gate = evaluatePayerGate({
      organizationId: ORG,
      boundOrganizationId: ORG,
      role: "administrator",
      operation: "authorization_submission",
      adapterId: "future-payer",
      adapterMode: "real",
      configuration,
    });
    assert.equal(gate.allowed, false);
    assert.equal(gate.reason, "real_operations_disabled");
    assert.equal(planWorkflow(facts()).realPayerOperationsEnabled, false);
  });
});
