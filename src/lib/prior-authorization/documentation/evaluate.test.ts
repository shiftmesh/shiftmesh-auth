import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { simulatedDocumentationAdapter } from "./catalog.ts";
import { proposeDocumentation, staffDocumentationExceptions } from "./evaluate.ts";
import type { DocumentationInquiry, DocumentationRuleAdapter, DocumentIndicator } from "./types.ts";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const EVALUATED_AT = "2026-11-06T22:00:00.000Z";

function indicator(
  itemCode: string,
  status: DocumentIndicator["status"] = "complete",
  reference = `doc-${itemCode}`,
): DocumentIndicator {
  return { reference, itemCode, status };
}

function inquiry(overrides: Partial<DocumentationInquiry> = {}): DocumentationInquiry {
  return {
    organizationId: ORG,
    serviceName: "TMS",
    procedureCode: null,
    serviceDate: "2026-06-01",
    documents: [
      indicator("clinical_evaluation"),
      indicator("diagnosis"),
      indicator("treatment_history"),
      indicator("medication_trial"),
    ],
    ...overrides,
  };
}

function propose(overrides: Partial<DocumentationInquiry> = {}, adapter?: DocumentationRuleAdapter) {
  const row = inquiry(overrides);
  return proposeDocumentation({
    inquiry: row,
    boundOrganizationId: row.organizationId,
    evaluatedAt: EVALUATED_AT,
    adapter,
  });
}

describe("documentation readiness", () => {
  it("marks a fully indicated TMS checklist complete without authorizing billing", () => {
    const result = propose();
    assert.equal(result.readiness, "complete");
    assert.equal(result.exception, null);
    assert.equal(result.ruleId, "FD-TMS-2026");
    assert.equal(result.ruleVersion, "2026.1");
    assert.deepEqual(result.evidenceReferences, ["FD-EV-TMS-2026"]);
    assert.equal(result.evaluatedAt, EVALUATED_AT);
    assert.equal(result.adapterId, simulatedDocumentationAdapter.id);
    assert.equal(result.authorizesBilling, false);
    assert.equal(result.recordsApproval, false);
    assert.equal(result.recordsSubmission, false);
    assert.deepEqual(result.missingItemCodes, []);
  });

  it("lists only the missing service-specific items", () => {
    const result = propose({
      serviceName: "Spravato",
      documents: [indicator("clinical_evaluation"), indicator("diagnosis", "not_required")],
    });
    assert.equal(result.readiness, "incomplete");
    assert.deepEqual(result.missingItemCodes, ["medication_trial", "treatment_history"]);
  });

  it("does not treat an empty checklist as complete", () => {
    const result = propose({
      serviceName: "Medication management",
      documents: [],
    });
    assert.equal(result.readiness, "incomplete");
    assert.deepEqual(result.missingItemCodes, [
      "clinical_evaluation",
      "diagnosis",
      "medication_list",
    ]);
  });

  it("routes conflicting indicators to unknown and does not call the item complete", () => {
    const result = propose({
      documents: [
        indicator("clinical_evaluation", "complete", "doc-1"),
        indicator("clinical_evaluation", "missing", "doc-2"),
        indicator("diagnosis"),
        indicator("treatment_history"),
        indicator("medication_trial"),
      ],
    });
    assert.equal(result.readiness, "unknown");
    assert.equal(result.exception, "conflicting");
    assert.equal(result.ruleId, null);
  });

  it("routes a service date outside the rule window to outdated", () => {
    const result = propose({
      serviceName: "Psychotherapy",
      serviceDate: "2024-06-01",
      documents: [indicator("clinical_evaluation"), indicator("diagnosis"), indicator("treatment_history")],
    });
    assert.equal(result.readiness, "unknown");
    assert.equal(result.exception, "outdated");
    assert.equal(result.recordsApproval, false);
  });

  it("does not select a dated rule when the service date is missing", () => {
    const result = propose({ serviceDate: null, documents: [] });
    assert.equal(result.readiness, "unknown");
    assert.equal(result.exception, "incomplete");
    assert.equal(result.ruleId, null);
    assert.match(result.reason, /Service date is not recorded/);
  });

  it("reports a stored missing indicator without inventing the rest of the checklist", () => {
    const result = propose({
      serviceDate: null,
      documents: [indicator("medication_trial", "missing", "opaque-1")],
    });
    assert.deepEqual(result.missingItemCodes, ["medication_trial"]);
    assert.doesNotMatch(result.reason, /narrative|diagnosis text|signature/i);
  });

  it("routes an unsupported service to unknown", () => {
    const result = propose({ serviceName: "Unsupported service", documents: [] });
    assert.equal(result.readiness, "unknown");
    assert.equal(result.exception, "unknown");
  });

  it("does not return another organization's document codes", () => {
    const result = proposeDocumentation({
      inquiry: inquiry({ organizationId: OTHER, documents: [indicator("diagnosis", "missing")] }),
      boundOrganizationId: ORG,
      evaluatedAt: EVALUATED_AT,
    });
    assert.equal(result.organizationId, ORG);
    assert.equal(result.readiness, "unknown");
    assert.deepEqual(result.missingItemCodes, []);
    assert.deepEqual(result.evidenceReferences, []);
  });

  it("shows only cases that are not complete", () => {
    const complete = propose();
    const incomplete = propose({ documents: [] });
    const queued = staffDocumentationExceptions([
      { caseCode: "PA-1", proposal: complete },
      { caseCode: "PA-2", proposal: incomplete },
    ]);
    assert.deepEqual(
      queued.map((item) => item.caseCode),
      ["PA-2"],
    );
  });
});
