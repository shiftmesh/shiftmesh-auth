import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizeEvidencePayload } from "./audit.ts";
import { evaluateAutomatedEligibility } from "./evaluate.ts";
import { decisionFingerprint } from "./idempotency.ts";
import { mapSimulatedResponse } from "./map-response.ts";
import { classifyEligibilityResponse } from "./rules.ts";
import {
  DEMO_COVERAGE_WORDING,
  DEMO_EFFECTIVE_ON,
  DEMO_POLICY_CODE,
  DEMO_REFERENCE,
  DEMO_VERIFICATION_SOURCE,
  inquireSimulatedPayer,
} from "./simulated-payer.ts";
import type { EligibilityInquiry, SimulatedEligibilityResponse } from "./types.ts";

const ORG_A = "00000000-0000-4000-8000-0000000000a1";
const ORG_B = "00000000-0000-4000-8000-0000000000b2";
const CASE_A = "00000000-0000-4000-8000-0000000000c3";
const CASE_B = "00000000-0000-4000-8000-0000000000c4";
const RECEIVED_AT = "2026-11-03T18:00:00.000Z";

function inquiry(overrides: Partial<EligibilityInquiry> = {}): EligibilityInquiry {
  return {
    organizationId: ORG_A,
    vobCaseId: CASE_A,
    policyCode: DEMO_POLICY_CODE,
    transactionId: "txn-demo-001",
    ...overrides,
  };
}

function evaluate(overrides: Partial<EligibilityInquiry> = {}, scope: readonly string[] = [ORG_A]) {
  return evaluateAutomatedEligibility({
    inquiry: inquiry(overrides),
    receivedAt: RECEIVED_AT,
    scope,
    existingAttempt: null,
  });
}

describe("simulated payer verification", () => {
  it("accepts the fictional verified active response and stores its stated fields", () => {
    const result = evaluate();
    assert.equal(result.access, "allowed");
    assert.equal(result.attempt, "apply");
    assert.equal(result.updateCase, true);
    assert.equal(result.checklist, "complete");
    assert.equal(result.decision?.outcome, "accepted");
    assert.equal(result.decision?.eligibility?.eligibilityStatus, "active");
    assert.equal(result.decision?.eligibility?.effectiveOn, DEMO_EFFECTIVE_ON);
    assert.equal(result.decision?.eligibility?.verificationSource, DEMO_VERIFICATION_SOURCE);
    assert.equal(result.decision?.eligibility?.coverageStatusText, DEMO_COVERAGE_WORDING);
    assert.equal(result.decision?.eligibility?.referenceNumber, DEMO_REFERENCE);
    assert.deepEqual(result.audit, {
      source: "eligibility_automation",
      adapter: "simulated-payer",
      outcome: "accepted",
      eligibility_status: "active",
    });
    assert.equal(JSON.stringify(result.audit).includes(DEMO_REFERENCE), false);
    assert.equal(result.evidence?.referenceNumber, DEMO_REFERENCE);
    assert.equal(result.evidence?.coverageWording, DEMO_COVERAGE_WORDING);
  });

  it("does not complete an incomplete response or invent its effective date", () => {
    const result = evaluate({ policyCode: "FICTIONAL-E2E-INCOMPLETE" });
    const response = inquireSimulatedPayer(inquiry({ policyCode: "FICTIONAL-E2E-INCOMPLETE" }), RECEIVED_AT);
    assert.equal(response.body.kind, "benefit");
    if (response.body.kind === "benefit") {
      assert.equal(response.body.effectiveOn, null);
    }
    assert.equal(result.decision?.outcome, "human_review");
    assert.equal(result.decision?.eligibility, null);
    assert.equal(result.updateCase, false);
    assert.equal(result.checklist, null);
    assert.equal(result.evidence?.effectiveOn, null);
    assert.equal(result.evidence?.eligibilityStatus, null);
    assert.equal(result.audit?.eligibility_status, undefined);
  });

  it("sends a payer rejection to human review without a coverage finding", () => {
    const result = evaluate({ policyCode: "FICTIONAL-E2E-REJECT" });
    assert.equal(result.decision?.outcome, "human_review");
    assert.equal(result.decision?.eligibility, null);
    assert.equal(result.updateCase, false);
    assert.match(result.decision?.reason ?? "", /not_found/);
  });

  it("classifies a timeout as retryable and does not update the case", () => {
    const result = evaluate({ policyCode: "FICTIONAL-E2E-TIMEOUT" });
    assert.equal(result.decision?.outcome, "retryable");
    assert.equal(result.updateCase, false);
    assert.equal(result.checklist, null);
    assert.equal(result.evidence?.eligibilityStatus, null);
  });

  it("does not copy the demo active policy onto an unrecognized policy", () => {
    const result = evaluate({ policyCode: "FICTIONAL-NOT-IN-CATALOG" });
    assert.equal(result.decision?.outcome, "human_review");
    assert.equal(result.decision?.eligibility, null);
    assert.equal(JSON.stringify(result.decision).includes(DEMO_REFERENCE), false);
    assert.equal(JSON.stringify(result.evidence).includes(DEMO_COVERAGE_WORDING), false);
  });

  it("keeps a pending payer status out of the completed checklist", () => {
    const result = evaluate({ policyCode: "FICTIONAL-E2E-PENDING" });
    assert.equal(result.decision?.outcome, "human_review");
    assert.equal(result.checklist, null);
    assert.equal(result.evidence?.eligibilityStatus, null);
    assert.equal(result.evidence?.coverageWording, null);
  });

  it("accepts verified inactive coverage without rewriting it to active", () => {
    const result = evaluate({ policyCode: "FICTIONAL-E2E-INACTIVE" });
    assert.equal(result.decision?.outcome, "accepted");
    assert.equal(result.decision?.eligibility?.eligibilityStatus, "inactive");
    assert.equal(result.checklist, "complete");
    assert.equal(result.audit?.eligibility_status, "inactive");
  });
});

describe("duplicate transactions and organization scope", () => {
  it("replays the same transaction without a second case update", () => {
    const first = evaluate();
    assert.ok(first.attemptRecord);
    const second = evaluateAutomatedEligibility({
      inquiry: inquiry(),
      receivedAt: RECEIVED_AT,
      scope: [ORG_A],
      existingAttempt: first.attemptRecord,
    });
    assert.equal(second.attempt, "replay");
    assert.equal(second.updateCase, false);
    assert.equal(second.audit, null);
    assert.equal(second.evidence, null);
    assert.equal(second.attemptRecord?.fingerprint, first.attemptRecord?.fingerprint);
  });

  it("conflicts when the same transaction id is reused for another case", () => {
    const first = evaluate();
    assert.ok(first.attemptRecord);
    const second = evaluateAutomatedEligibility({
      inquiry: inquiry({ vobCaseId: CASE_B }),
      receivedAt: RECEIVED_AT,
      scope: [ORG_A],
      existingAttempt: first.attemptRecord,
    });
    assert.equal(second.attempt, "conflict");
    assert.equal(second.updateCase, false);
    assert.equal(second.audit, null);
  });

  it("does not read or apply a policy outside the worker scope", () => {
    const result = evaluate({ organizationId: ORG_B }, [ORG_A]);
    assert.equal(result.access, "outside_worker_scope");
    assert.equal(result.attempt, "not_run");
    assert.equal(result.decision, null);
    assert.equal(result.evidence, null);
    assert.equal(result.audit, null);
    assert.equal(result.updateCase, false);
  });

  it("denies an empty worker scope", () => {
    const result = evaluate({}, []);
    assert.equal(result.access, "outside_worker_scope");
    assert.equal(result.updateCase, false);
  });

  it("treats the same transaction id in another organization as a separate key", () => {
    const first = evaluate();
    assert.ok(first.attemptRecord);
    const otherOrganization = evaluateAutomatedEligibility({
      inquiry: inquiry({ organizationId: ORG_B, vobCaseId: CASE_B }),
      receivedAt: RECEIVED_AT,
      scope: [ORG_B],
      existingAttempt: first.attemptRecord,
    });
    assert.equal(otherOrganization.access, "allowed");
    assert.equal(otherOrganization.attempt, "apply");
    assert.notEqual(otherOrganization.attemptRecord?.fingerprint, "");
  });
});

describe("mapping and evidence sanitizing", () => {
  it("rejects an invalid date and an inverted date range", () => {
    const invalid = responseWithBenefit({ effectiveOn: "2026-13-01" });
    assert.equal(mapSimulatedResponse(invalid).ok, false);
    const inverted = responseWithBenefit({
      effectiveOn: "2026-12-01",
      terminationOn: "2026-11-01",
    });
    const invertedMap = mapSimulatedResponse(inverted);
    assert.equal(invertedMap.ok, false);
    if (!invertedMap.ok) {
      assert.equal(invertedMap.reason, "inverted_dates");
    }
    assert.equal(classifyEligibilityResponse(inverted, invertedMap).outcome, "human_review");
  });

  it("removes identifiers and credentials without adding coverage", () => {
    const sanitized = sanitizeEvidencePayload({
      member_id: "SHOULD-NOT-REMAIN",
      group_number: "GROUP",
      subscriberName: "Fictional Person",
      password: "secret",
      client_secret: "secret",
      benefitStatus: "active",
    });
    const encoded = JSON.stringify(sanitized);
    assert.equal(encoded.includes("SHOULD-NOT-REMAIN"), false);
    assert.equal(encoded.includes("GROUP"), false);
    assert.equal(encoded.includes("Fictional Person"), false);
    assert.equal(encoded.includes("secret"), false);
    assert.deepEqual(sanitized, { benefitStatus: "active" });
  });

  it("does not apply a blank transaction id or one that can carry an identifier", () => {
    for (const transactionId of ["   ", "member@example.test", "SM-1001 Jane Doe"]) {
      const result = evaluate({ transactionId });
      assert.equal(result.attempt, "not_run");
      assert.equal(result.updateCase, false);
      assert.equal(result.decision, null);
      assert.equal(result.evidence, null);
    }
  });

  it("keeps the accepted fingerprint stable for the same case and decision", () => {
    const result = evaluate();
    assert.ok(result.decision);
    assert.equal(
      decisionFingerprint(CASE_A, result.decision),
      decisionFingerprint(CASE_A, result.decision),
    );
    assert.notEqual(
      decisionFingerprint(CASE_A, result.decision),
      decisionFingerprint(CASE_B, result.decision),
    );
  });
});

function responseWithBenefit(
  benefit: Partial<Extract<SimulatedEligibilityResponse["body"], { kind: "benefit" }>>,
): SimulatedEligibilityResponse {
  return {
    adapter: "simulated-payer",
    transactionId: "txn-map",
    receivedAt: RECEIVED_AT,
    organizationId: ORG_A,
    policyCode: "FICTIONAL-MAP",
    payerName: "Fictional E2E Payer",
    body: {
      kind: "benefit",
      benefitStatus: "active",
      confidence: "verified",
      effectiveOn: DEMO_EFFECTIVE_ON,
      terminationOn: null,
      coverageWording: DEMO_COVERAGE_WORDING,
      referenceNumber: DEMO_REFERENCE,
      verificationSource: DEMO_VERIFICATION_SOURCE,
      ...benefit,
    },
  };
}
