import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { correctionReadiness, countResumePostures } from "@/lib/workflow/resume";

describe("verified workflow resumption", () => {
  it("accepts corrected facts and rejects stale, conflicting, and closed decisions", () => {
    assert.equal(
      correctionReadiness({
        state: "needs_review",
        failureCategory: "missing_eligibility",
        stage: "eligibility_verification",
        kind: "eligibility_corrected",
        eligibility: "verified",
        documentation: null,
        reauthorizationRecorded: false,
      }),
      "ready_for_reevaluation",
    );
    assert.equal(
      correctionReadiness({
        state: "needs_review",
        failureCategory: "outdated_eligibility",
        stage: "eligibility_verification",
        kind: "eligibility_corrected",
        eligibility: "outdated",
        documentation: null,
        reauthorizationRecorded: false,
      }),
      "still_blocked",
    );
    assert.equal(
      correctionReadiness({
        state: "needs_review",
        failureCategory: "conflicting_eligibility",
        stage: "eligibility_verification",
        kind: "conflict_resolved",
        eligibility: "conflicting",
        documentation: null,
        reauthorizationRecorded: false,
      }),
      "still_blocked",
    );
    assert.equal(
      correctionReadiness({
        state: "needs_review",
        failureCategory: "conflicting_eligibility",
        stage: "eligibility_verification",
        kind: "conflict_resolved",
        eligibility: "verified",
        documentation: null,
        reauthorizationRecorded: false,
      }),
      "ready_for_reevaluation",
    );
    assert.equal(
      correctionReadiness({
        state: "needs_review",
        failureCategory: "missing_documentation",
        stage: "documentation_check",
        kind: "documentation_completed",
        eligibility: "verified",
        documentation: "missing",
        reauthorizationRecorded: false,
      }),
      "still_blocked",
    );
    assert.equal(
      correctionReadiness({
        state: "needs_review",
        failureCategory: "missing_documentation",
        stage: "documentation_check",
        kind: "documentation_completed",
        eligibility: "verified",
        documentation: "ready",
        reauthorizationRecorded: false,
      }),
      "ready_for_reevaluation",
    );
    assert.equal(
      correctionReadiness({
        state: "retry_wait",
        failureCategory: "transient",
        stage: "pa_requirement",
        kind: "transient_cleared",
        eligibility: "missing",
        documentation: null,
        reauthorizationRecorded: false,
      }),
      "ready_for_reevaluation",
    );
    for (const failureCategory of ["permanent", "retry_exhausted", "payer_denial", "medical_necessity", "clinical_judgment"]) {
      assert.equal(
        correctionReadiness({
          state: "failed",
          failureCategory,
          stage: "documentation_check",
          kind: "documentation_completed",
          eligibility: "verified",
          documentation: "ready",
          reauthorizationRecorded: false,
        }),
        "not_resumable",
      );
    }
  });

  it("does not count an administrative closure as a verified resume", () => {
    const counts = countResumePostures([
      { resumePosture: "awaiting_evidence", resolution: null, evidenceVerified: false },
      { resumePosture: "ready_for_reevaluation", resolution: null, evidenceVerified: false },
      { resumePosture: "resumed", resolution: "verified_evidence", evidenceVerified: true },
      { resumePosture: "still_blocked", resolution: null, evidenceVerified: false },
      { resumePosture: "administratively_closed", resolution: "authorized", evidenceVerified: false },
    ]);
    assert.deepEqual(counts, {
      awaitingEvidence: 1,
      readyForReevaluation: 1,
      resumed: 1,
      stillBlocked: 1,
      administrativelyClosed: 1,
    });
  });
});
