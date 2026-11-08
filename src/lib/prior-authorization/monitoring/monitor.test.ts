import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildExceptionBoard, resolveClearedExceptions } from "@/lib/exceptions/consolidate";
import type { FactRead } from "@/lib/prior-authorization/model";
import { monitorAuthorization, type AuthorizationSnapshot } from "@/lib/prior-authorization/monitoring/monitor";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const EVALUATED_AT = "2026-11-06T18:00:00.000Z";
const LOADED: FactRead = { attempts: 1, unavailable: false, transient: false };

function documents() {
  return ["clinical_evaluation", "diagnosis", "medication_list"].map((itemCode, index) => ({
    reference: `doc-${index + 1}`,
    itemCode,
    status: "complete" as const,
  }));
}

function snapshot(overrides: Partial<AuthorizationSnapshot> = {}): AuthorizationSnapshot {
  return {
    organizationId: ORG,
    id: "case-1",
    caseCode: "PA-7001",
    serviceName: "Medication management",
    procedureCode: "99214",
    serviceOn: "2026-04-02",
    payerName: "Fictional Payer A",
    planType: "Medicaid",
    dueOn: "2027-06-01",
    queueStatus: "documentation_required",
    decision: {
      kind: "approved",
      effectiveOn: "2026-04-02",
      expirationOn: "2026-12-20",
      approvedUnits: 10,
    },
    usedUnits: 4,
    documentItems: documents(),
    eligibility: { state: "verified", status: "active", coverageReference: "coverage-1" },
    ...overrides,
  };
}

function monitor(overrides: Partial<AuthorizationSnapshot> = {}, evaluatedAt = EVALUATED_AT) {
  return monitorAuthorization({
    boundOrganizationId: ORG,
    evaluatedAt,
    authorization: snapshot(overrides),
  });
}

describe("authorization monitoring", () => {
  it("flags an approaching expiration without using the operational due date", () => {
    const result = monitor({ decision: { kind: "approved", effectiveOn: "2026-04-02", expirationOn: "2026-11-20", approvedUnits: 10 } });
    assert.equal(result.status, "approved");
    assert.equal(result.remainingUnits, 6);
    assert.equal(result.exceptions.some((item) => item.issueKey === "authorization:expiring"), true);
    assert.equal(result.exceptions.find((item) => item.issueKey === "authorization:expiring")?.deadline, "2026-11-20");
    assert.equal(result.dueOn, undefined);
    assert.equal(result.extendsAuthorization, false);
    assert.equal(result.submitsReauthorization, false);
    assert.equal(result.changesUtilization, false);
    assert.equal(result.recordsApproval, false);
  });

  it("marks a passed expiration date as expired", () => {
    const result = monitor({
      decision: { kind: "approved", effectiveOn: "2026-01-01", expirationOn: "2026-11-05", approvedUnits: 10 },
    });
    assert.equal(result.status, "expired");
    assert.equal(result.exceptions.some((item) => item.issueKey === "authorization:expired"), true);
    assert.equal(result.attention, "automatic_follow_up");
    assert.equal(result.reauthorization, "prepared");
  });

  it("detects exhausted visits and a near limit from approved units only", () => {
    const exhausted = monitor({
      serviceName: "TMS",
      decision: { kind: "approved", effectiveOn: "2026-01-01", expirationOn: "2026-12-20", approvedUnits: 8 },
      usedUnits: 8,
    });
    const near = monitor({
      serviceName: "TMS",
      decision: { kind: "approved", effectiveOn: "2026-01-01", expirationOn: "2026-12-20", approvedUnits: 8 },
      usedUnits: 6,
    });
    const outside = monitor({
      serviceName: "TMS",
      decision: { kind: "approved", effectiveOn: "2026-01-01", expirationOn: "2026-12-20", approvedUnits: 8 },
      usedUnits: 3,
    });
    assert.equal(exhausted.status, "exhausted");
    assert.equal(exhausted.remainingUnits, 0);
    assert.equal(near.exceptions.some((item) => item.issueKey === "authorization:near_limit"), true);
    assert.equal(near.remainingUnits, 2);
    assert.equal(outside.exceptions.some((item) => item.issueKey.startsWith("authorization:")), false);
  });

  it("does not treat a missing decision as approval", () => {
    const missing = monitor({ decision: null, queueStatus: "documentation_required" });
    const pending = monitor({ decision: null, queueStatus: "payer_review" });
    const placeholder = monitor({
      decision: { kind: "none", effectiveOn: null, expirationOn: null, approvedUnits: 0 },
      usedUnits: 0,
    });
    assert.equal(missing.status, "unknown");
    assert.equal(missing.remainingUnits, null);
    assert.equal(missing.exceptions.length, 0);
    assert.equal(pending.status, "pending");
    assert.equal(pending.recordsApproval, false);
    assert.equal(placeholder.status, "unknown");
    assert.equal(placeholder.remainingUnits, null);
  });

  it("keeps a denial from becoming remaining units", () => {
    const result = monitor({
      decision: { kind: "denied", effectiveOn: null, expirationOn: null, approvedUnits: 0 },
      usedUnits: 0,
    });
    assert.equal(result.status, "denied");
    assert.equal(result.remainingUnits, null);
    assert.equal(result.exceptions.length, 0);
    assert.equal(result.reauthorization, "not_applicable");
  });

  it("leaves missing or unreliable utilization unknown", () => {
    const missing = monitor({ usedUnits: null });
    const fractional = monitor({ usedUnits: 1.5 });
    assert.equal(missing.remainingUnits, null);
    assert.equal(missing.exceptions.some((item) => item.issueKey === "authorization:utilization_missing"), true);
    assert.equal(missing.status, "approved");
    assert.equal(fractional.remainingUnits, null);
    assert.equal(fractional.exceptions.some((item) => item.issueKey === "authorization:utilization_unreliable"), true);
    assert.notEqual(fractional.status, "exhausted");
  });

  it("does not calculate units when the queue and decision conflict", () => {
    const result = monitor({
      queueStatus: "approved",
      decision: { kind: "denied", effectiveOn: null, expirationOn: "2026-11-01", approvedUnits: 0 },
      usedUnits: 3,
    });
    assert.equal(result.status, "unknown");
    assert.equal(result.remainingUnits, null);
    assert.equal(result.exceptions[0]?.issueKey, "authorization:conflict");
    assert.equal(result.reauthorization, "not_applicable");
  });

  it("does not copy another organization's authorization", () => {
    const result = monitorAuthorization({
      boundOrganizationId: ORG,
      evaluatedAt: EVALUATED_AT,
      authorization: snapshot({
        organizationId: OTHER,
        caseCode: "PA-SECRET",
        decision: { kind: "approved", effectiveOn: "2026-01-01", expirationOn: "2026-11-01", approvedUnits: 4 },
      }),
    });
    assert.equal(result.caseCode, "");
    assert.equal(result.exceptions.length, 0);
    assert.equal(JSON.stringify(result).includes("PA-SECRET"), false);
  });

  it("routes a clinical gap to review and a prepared draft to follow-up", () => {
    const clinical = monitor({
      serviceName: "TMS",
      procedureCode: "90867",
      documentItems: [],
      decision: { kind: "approved", effectiveOn: "2026-01-01", expirationOn: "2026-11-05", approvedUnits: 8 },
      usedUnits: 1,
    });
    assert.notEqual(clinical.reauthorization, "prepared");
    assert.equal(clinical.attention, "clinical_review");
    assert.equal(clinical.exceptions[0]?.nextAction, "review_reauthorization");
  });

  it("clears an expiration exception when the stored date is no longer inside the window", () => {
    const open = boardFor({ decision: { kind: "approved", effectiveOn: "2026-01-01", expirationOn: "2026-11-20", approvedUnits: 10 } });
    const closed = boardFor({ decision: { kind: "approved", effectiveOn: "2026-01-01", expirationOn: "2027-06-01", approvedUnits: 10 } });
    const resolved = resolveClearedExceptions([...open.staff], [...closed.staff]);
    assert.equal(open.staff.some((item) => item.issueKey === "authorization:expiring"), true);
    assert.equal(closed.staff.some((item) => item.issueKey === "authorization:expiring"), false);
    assert.equal(resolved.some((item) => item.id.endsWith("authorization:expiring")), true);
    assert.equal(resolved.every((item) => item.explanation === "The underlying issue is no longer present."), true);
  });

  it("does not duplicate an expiration exception", () => {
    const first = boardFor({ decision: { kind: "approved", effectiveOn: "2026-01-01", expirationOn: "2026-11-20", approvedUnits: 10 } });
    const second = boardFor({ decision: { kind: "approved", effectiveOn: "2026-01-01", expirationOn: "2026-11-20", approvedUnits: 10 } });
    const keys = first.staff.filter((item) => item.issueKey === "authorization:expiring");
    assert.equal(keys.length, 1);
    assert.equal(first.fingerprint, second.fingerprint);
  });
});

function boardFor(overrides: Partial<AuthorizationSnapshot>) {
  const item = snapshot(overrides);
  return buildExceptionBoard({
    boundOrganizationId: ORG,
    evaluatedAt: EVALUATED_AT,
    priorAuthorizations: [
      {
        ...item,
        documentRead: LOADED,
        eligibilityRead: LOADED,
      },
    ],
    priorAuthorizationRead: LOADED,
    vobSubjects: [],
    vobRead: LOADED,
    eligibilityReviews: [],
    eligibilityRead: LOADED,
  });
}
