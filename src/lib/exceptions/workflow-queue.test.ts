import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildExceptionBoard } from "@/lib/exceptions/consolidate";
import { summarizeWorkflowOperations } from "@/lib/workflow/resume";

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
    assert.equal(result.staff[0]?.audit.explanation.includes("Awaiting evidence"), true);
    assert.equal(result.staff[0]?.audit.explanation.includes("not payer-verified"), true);
    assert.equal(result.staff[0]?.audit.explanation.includes("job-3"), false);
    assert.equal(result.staff[0]?.recordsApproval, false);
  });

  it("separates ready, blocked, resumed, and administrative closure", () => {
    const result = board([
      {
        id: "ex-ready",
        organizationId: ORG,
        jobId: "job-ready",
        stage: "eligibility_verification",
        category: "missing_eligibility",
        posture: "ready_for_reevaluation",
      },
      {
        id: "ex-blocked",
        organizationId: ORG,
        jobId: "job-blocked",
        stage: "eligibility_verification",
        category: "outdated_eligibility",
        posture: "still_blocked",
      },
      {
        id: "ex-closed",
        organizationId: ORG,
        jobId: "job-closed",
        stage: "documentation_check",
        category: "missing_documentation",
        posture: "administratively_closed",
      },
      {
        id: "ex-resumed",
        organizationId: ORG,
        jobId: "job-resumed",
        stage: "pa_requirement",
        category: "conflicting_eligibility",
        posture: "resumed",
      },
    ]);
    const explanations = result.staff.map((item) => item.audit.explanation);
    assert.equal(explanations.some((item) => item.startsWith("Ready for reevaluation")), true);
    assert.equal(explanations.some((item) => item.startsWith("Blocked recovery")), true);
    assert.equal(
      explanations.some((item) => item.startsWith("Administratively closed but not evidence-verified")),
      true,
    );
    assert.equal(explanations.some((item) => item.includes("Successfully resumed")), false);
    assert.equal(result.staff.length, 3);
    assert.equal(result.staff.every((item) => item.recordsApproval === false), true);
    const summary = summarizeWorkflowOperations({
      exceptions: [
        { category: "missing_eligibility", resumePosture: "ready_for_reevaluation", resolution: null },
        { category: "outdated_eligibility", resumePosture: "still_blocked", resolution: null },
        { category: "missing_documentation", resumePosture: "administratively_closed", resolution: "authorized" },
        { category: "conflicting_eligibility", resumePosture: "resumed", resolution: "verified_evidence" },
      ],
      events: [
        { action: "automated_recovery" },
        { action: "blocked_recovery" },
        { action: "health_recovered" },
      ],
    });
    assert.equal(result.staff.length, summary.humanRequired);
    assert.equal(result.workflowOperations?.humanRequired, summary.humanRequired);
    assert.equal(summary.automated, 1);
    assert.equal(summary.blocked, 1);
    assert.equal(summary.recovered, 1);
    assert.equal(result.workflowOperations?.recovered, 0);
  });

  it("ranks retry exhaustion and conflicting evidence ahead of missing documentation", () => {
    const result = board([
      {
        id: "missing",
        organizationId: ORG,
        jobId: "job-missing",
        stage: "documentation_check",
        category: "missing_documentation",
        posture: "awaiting_evidence",
      },
      {
        id: "exhausted",
        organizationId: ORG,
        jobId: "job-exhausted",
        stage: "packet_preparation",
        category: "retry_exhausted",
        posture: "still_blocked",
      },
      {
        id: "conflict",
        organizationId: ORG,
        jobId: "job-conflict",
        stage: "eligibility_verification",
        category: "conflicting_eligibility",
        posture: "awaiting_evidence",
      },
    ]);
    assert.deepEqual(
      result.staff.map((item) => item.issueKey),
      [
        "workflow:retry_exhausted:still_blocked",
        "workflow:conflicting_eligibility:awaiting_evidence",
        "workflow:missing_documentation:awaiting_evidence",
      ],
    );
  });

  it("fails closed when persisted workflow exceptions cannot be read", () => {
    const result = board(null);
    assert.equal(result.sourcesIncomplete, true);
    assert.equal(result.staff.some((item) => item.subjectCode === "Workflow exceptions"), true);
  });
});
