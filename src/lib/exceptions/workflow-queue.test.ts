import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildExceptionBoard } from "@/lib/exceptions/consolidate";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const LOADED = { attempts: 1, unavailable: false, transient: false };

function board(workflowExceptions: Parameters<typeof buildExceptionBoard>[0]["workflowExceptions"]) {
  return buildExceptionBoard({
    boundOrganizationId: ORG,
    evaluatedAt: "2026-11-08T20:00:00.000Z",
    priorAuthorizations: [],
    priorAuthorizationRead: LOADED,
    vobSubjects: [],
    vobRead: LOADED,
    eligibilityReviews: [],
    eligibilityRead: LOADED,
    workflowExceptions,
  });
}

describe("durable workflow exceptions on the action queue", () => {
  it("shows one staff item and hides another organization and automatic categories", () => {
    const result = board([
      {
        id: "ex-1",
        organizationId: ORG,
        jobId: "job-1",
        stage: "documentation_check",
        category: "missing_documentation",
      },
      {
        id: "ex-1",
        organizationId: ORG,
        jobId: "job-1",
        stage: "documentation_check",
        category: "missing_documentation",
      },
      {
        id: "ex-2",
        organizationId: ORG,
        jobId: "job-2",
        stage: "eligibility_verification",
        category: "transient",
      },
      {
        id: "ex-3",
        organizationId: OTHER,
        jobId: "job-3",
        stage: "eligibility_verification",
        category: "missing_eligibility",
      },
    ]);
    assert.equal(result.staff.length, 1);
    assert.equal(result.staff[0]?.subjectCode, "documentation_check");
    assert.equal(result.staff[0]?.href, null);
    assert.equal(result.staff[0]?.recordsApproval, false);
    assert.equal(result.staff[0]?.audit.explanation.includes("job-3"), false);
  });

  it("fails closed when persisted workflow exceptions cannot be read", () => {
    const result = board(null);
    assert.equal(result.sourcesIncomplete, true);
    assert.equal(result.staff.some((item) => item.subjectCode === "Workflow exceptions"), true);
  });
});
