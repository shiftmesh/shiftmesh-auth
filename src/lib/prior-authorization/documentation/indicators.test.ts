import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { interpretDocumentRows } from "./indicators.ts";
import { proposeDocumentation, readinessForStoredCases, unavailableDocumentation } from "./evaluate.ts";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const CASE_ID = "00000000-0000-4000-8000-0000000000c1";
const EVALUATED_AT = "2026-11-06T23:00:00.000Z";

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "00000000-0000-4000-8000-0000000000d1",
    organization_id: ORG,
    prior_authorization_case_id: CASE_ID,
    item_code: "clinical_evaluation",
    status: "missing",
    ...overrides,
  };
}

describe("document retrieval", () => {
  it("keeps a database error distinct from an empty checklist", () => {
    const failed = interpretDocumentRows({ organizationId: ORG, failed: true, rows: [] });
    const empty = interpretDocumentRows({ organizationId: ORG, failed: false, rows: [] });
    assert.equal(failed.ok, false);
    assert.equal(empty.ok, true);
    if (empty.ok) {
      assert.equal(empty.byCase.size, 0);
    }
  });

  it("fails closed when a row belongs to another organization", () => {
    const result = interpretDocumentRows({
      organizationId: ORG,
      failed: false,
      rows: [row({ organization_id: OTHER })],
    });
    assert.equal(result.ok, false);
  });

  it("reads a successful missing indicator without treating retrieval failure as that result", () => {
    const recorded = interpretDocumentRows({
      organizationId: ORG,
      failed: false,
      rows: [row()],
    });
    assert.equal(recorded.ok, true);
    if (!recorded.ok) return;
    const stored = readinessForStoredCases(
      [
        {
          caseCode: "PA-1",
          organizationId: ORG,
          serviceName: "TMS",
          documentItems: recorded.byCase.get(CASE_ID) ?? [],
        },
      ],
      EVALUATED_AT,
    );
    assert.equal(stored.status, "ready");
    if (stored.status !== "ready") return;
    assert.equal(stored.items[0]?.proposal.readiness, "unknown");
    assert.notEqual(stored.items[0]?.proposal.readiness, "complete");

    const unavailable = readinessForStoredCases(
      [
        {
          caseCode: "PA-1",
          organizationId: ORG,
          serviceName: "TMS",
          documentItems: null,
        },
      ],
      EVALUATED_AT,
    );
    assert.equal(unavailable.status, "unavailable");
    const fallback = unavailableDocumentation(ORG, EVALUATED_AT);
    assert.equal(fallback.readiness, "unknown");
    assert.deepEqual(fallback.missingItemCodes, []);
    assert.equal(fallback.recordsApproval, false);
    assert.doesNotMatch(fallback.reason, /not complete/);
  });

  it("evaluates a retrieved checklist when the service date is known", () => {
    const result = proposeDocumentation({
      boundOrganizationId: ORG,
      evaluatedAt: EVALUATED_AT,
      inquiry: {
        organizationId: ORG,
        serviceName: "Medication management",
        procedureCode: null,
        serviceDate: "2026-06-01",
        documents: [
          { reference: "d1", itemCode: "clinical_evaluation", status: "complete" },
          { reference: "d2", itemCode: "diagnosis", status: "complete" },
          { reference: "d3", itemCode: "medication_list", status: "complete" },
        ],
      },
    });
    assert.equal(result.readiness, "complete");
    assert.equal(result.authorizesBilling, false);
  });
});
