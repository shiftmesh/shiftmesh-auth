import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { simulatedPayerRulesAdapter } from "./catalog.ts";
import { proposeRequirement, staffRequirementExceptions } from "./evaluate.ts";
import type { PayerRequirementAdapter, RequirementInquiry } from "./types.ts";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const EVALUATED_AT = "2026-11-06T20:00:00.000Z";

function inquiry(overrides: Partial<RequirementInquiry> = {}): RequirementInquiry {
  return {
    organizationId: ORG,
    payerName: "Fictional Payer A",
    planType: "Commercial",
    serviceName: "TMS",
    procedureCode: "90867",
    serviceDate: "2026-06-01",
    prerequisites: ["failed medication trial"],
    ...overrides,
  };
}

function propose(overrides: Partial<RequirementInquiry> = {}, adapter?: PayerRequirementAdapter) {
  const row = inquiry(overrides);
  return proposeRequirement({
    inquiry: row,
    boundOrganizationId: row.organizationId,
    evaluatedAt: EVALUATED_AT,
    adapter,
  });
}

describe("simulated prior authorization requirement rules", () => {
  it("matches a required TMS rule and keeps approval, submission, and billing closed", () => {
    const result = propose();
    assert.equal(result.answer, "required");
    assert.equal(result.exception, null);
    assert.equal(result.ruleId, "FP-A-TMS-90867");
    assert.equal(result.ruleVersion, "2026.1");
    assert.deepEqual(result.evidenceReferences, ["FP-A-EV-TMS-2026"]);
    assert.equal(result.evaluatedAt, EVALUATED_AT);
    assert.equal(result.adapterId, simulatedPayerRulesAdapter.id);
    assert.equal(result.authorizesBilling, false);
    assert.equal(result.recordsApproval, false);
    assert.equal(result.recordsSubmission, false);
  });

  it("matches not required only when the commercial medication rule is fully identified", () => {
    const result = propose({
      serviceName: "Medication management",
      procedureCode: "99214",
      prerequisites: [],
    });
    assert.equal(result.answer, "not_required");
    assert.equal(result.exception, null);
    assert.equal(result.ruleId, "FP-A-MM-99214-COM");
  });

  it("uses the plan-specific Medicaid rule instead of the commercial rule", () => {
    const result = propose({
      planType: "Medicaid",
      serviceName: "Medication management",
      procedureCode: "99214",
      prerequisites: [],
    });
    assert.equal(result.answer, "required");
    assert.equal(result.ruleId, "FP-A-MM-99214-MCAID");
  });

  it("does not treat a missing plan as not required when plan-specific rules disagree", () => {
    const result = propose({
      planType: null,
      serviceName: "Medication management",
      procedureCode: "99214",
      prerequisites: [],
    });
    assert.equal(result.answer, "unknown");
    assert.equal(result.exception, "incomplete");
    assert.equal(result.ruleId, null);
  });

  it("does not treat missing payer, code, or date as not required", () => {
    for (const overrides of [
      { payerName: null },
      { procedureCode: " " },
      { serviceDate: null },
      { serviceName: "" },
    ]) {
      const result = propose(overrides);
      assert.equal(result.answer, "unknown");
      assert.equal(result.exception, "incomplete");
      assert.notEqual(result.answer, "not_required");
    }
  });

  it("routes an unsupported procedure code to unknown", () => {
    const result = propose({ procedureCode: "00000" });
    assert.equal(result.answer, "unknown");
    assert.equal(result.exception, "unknown");
    assert.equal(result.ruleId, null);
  });

  it("routes a service date outside the rule window to outdated", () => {
    const result = propose({
      payerName: "Fictional Payer B",
      planType: null,
      procedureCode: "90867",
      serviceDate: "2026-06-01",
    });
    assert.equal(result.answer, "unknown");
    assert.equal(result.exception, "outdated");
    assert.deepEqual(result.evidenceReferences, ["FP-B-EV-TMS-2025"]);
  });

  it("routes a missing prerequisite to incomplete instead of the rule answer", () => {
    const result = propose({ prerequisites: [] });
    assert.equal(result.answer, "unknown");
    assert.equal(result.exception, "incomplete");
    assert.match(result.reason, /failed medication trial/);
  });

  it("routes conflicting current rules to unknown", () => {
    const adapter: PayerRequirementAdapter = {
      id: "test-conflict",
      listRules: () => [
        {
          id: "rule-yes",
          version: "1",
          payerName: "Fictional Payer A",
          planType: null,
          serviceName: "TMS",
          procedureCode: "90867",
          effectiveOn: "2026-01-01",
          expiresOn: null,
          prerequisites: [],
          answer: "required",
          evidenceReference: "yes-evidence",
        },
        {
          id: "rule-no",
          version: "1",
          payerName: "Fictional Payer A",
          planType: null,
          serviceName: "TMS",
          procedureCode: "90867",
          effectiveOn: "2026-01-01",
          expiresOn: null,
          prerequisites: [],
          answer: "not_required",
          evidenceReference: "no-evidence",
        },
      ],
    };
    const result = propose({ planType: null, prerequisites: [] }, adapter);
    assert.equal(result.answer, "unknown");
    assert.equal(result.exception, "conflicting");
    assert.equal(result.recordsApproval, false);
    assert.deepEqual(result.evidenceReferences, ["yes-evidence", "no-evidence"]);
  });

  it("does not evaluate another organization's inquiry", () => {
    const result = proposeRequirement({
      inquiry: inquiry({ organizationId: OTHER }),
      boundOrganizationId: ORG,
      evaluatedAt: EVALUATED_AT,
    });
    assert.equal(result.organizationId, ORG);
    assert.equal(result.answer, "unknown");
    assert.equal(result.exception, "unknown");
    assert.equal(result.ruleId, null);
    assert.deepEqual(result.evidenceReferences, []);
  });

  it("routes only unresolved proposals to the staff exception queue", () => {
    const resolved = propose();
    const unresolved = propose({ procedureCode: null });
    const queued = staffRequirementExceptions([resolved, unresolved]);
    assert.deepEqual(
      queued.map((item) => item.exception),
      ["incomplete"],
    );
  });
});
