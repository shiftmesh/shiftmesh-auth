import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildExceptionBoard } from "@/lib/exceptions/consolidate";
import type { FactRead } from "@/lib/prior-authorization/model";
import { monitorAuthorization, type AuthorizationSnapshot } from "@/lib/prior-authorization/monitoring/monitor";
import { describeAuthorizationUse } from "@/lib/prior-authorization/monitoring/presentation";
import { prepareStoredPacket } from "@/lib/prior-authorization/packet/prepare";

const ORG = "00000000-0000-4000-8000-0000000000a1";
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

function presented(overrides: Partial<AuthorizationSnapshot> = {}) {
  const authorization = snapshot(overrides);
  const packet = prepareStoredPacket(
    {
      ...authorization,
      documentRead: LOADED,
      eligibilityRead: LOADED,
    },
    EVALUATED_AT,
  );
  const monitored = monitorAuthorization({
    boundOrganizationId: ORG,
    evaluatedAt: EVALUATED_AT,
    authorization,
  });
  return { packet, monitored, use: describeAuthorizationUse(monitored, packet.disposition) };
}

describe("packet readiness stays separate from authorization validity", () => {
  it("keeps an expired approval with a complete packet unusable", () => {
    const { packet, monitored, use } = presented({
      decision: {
        kind: "approved",
        effectiveOn: "2026-01-01",
        expirationOn: "2026-11-05",
        approvedUnits: 10,
      },
    });
    assert.equal(packet.disposition, "submission_ready");
    assert.equal(packet.submitsAuthorization, false);
    assert.equal(use.packetLabel, "Packet draft complete");
    assert.equal(use.authorizationLabel, "Not currently usable");
    assert.match(use.notice, /not currently usable/);
    assert.match(use.notice, /not payer approval, treatment authorization, or billing authorization/);
    assert.doesNotMatch(`${use.packetLabel} ${use.notice}`, /submission[- ]ready/i);
    assert.equal(monitored.exceptions.some((item) => item.issueKey === "authorization:expired"), true);
    assert.equal(monitored.submitsReauthorization, false);
    const board = queue(snapshot({
      decision: {
        kind: "approved",
        effectiveOn: "2026-01-01",
        expirationOn: "2026-11-05",
        approvedUnits: 10,
      },
    }));
    assert.equal(board.staff.some((item) => item.issueKey === "authorization:expired"), true);
  });

  it("keeps exhausted visits with a complete packet unusable", () => {
    const { packet, monitored, use } = presented({
      decision: {
        kind: "approved",
        effectiveOn: "2026-01-01",
        expirationOn: "2026-12-20",
        approvedUnits: 8,
      },
      usedUnits: 8,
    });
    assert.equal(packet.disposition, "submission_ready");
    assert.equal(use.packetLabel, "Packet draft complete");
    assert.equal(use.authorizationLabel, "Not currently usable");
    assert.match(use.notice, /approved units have been used/i);
    assert.doesNotMatch(`${use.packetLabel} ${use.authorizationLabel} ${use.notice}`, /submission[- ]ready|authorized case/i);
    assert.equal(monitored.exceptions.some((item) => item.issueKey === "authorization:exhausted"), true);
    assert.equal(monitored.extendsAuthorization, false);
  });

  it("shows unknown when no approval is recorded", () => {
    const { use, monitored } = presented({ decision: null, queueStatus: "documentation_required" });
    assert.equal(monitored.status, "unknown");
    assert.equal(use.authorizationLabel, "Unknown");
    assert.match(use.notice, /not an approval/);
    assert.doesNotMatch(use.authorizationLabel, /approval|authorized/i);
    assert.equal(monitored.exceptions.some((item) => item.issueKey === "authorization:expired"), false);
  });

  it("shows a current approval without turning the packet into authorization", () => {
    const { packet, monitored, use } = presented();
    assert.equal(packet.disposition, "submission_ready");
    assert.equal(monitored.status, "approved");
    assert.equal(monitored.remainingUnits, 6);
    assert.equal(use.packetLabel, "Packet draft complete");
    assert.equal(use.authorizationLabel, "Current approval");
    assert.match(use.notice, /not payer approval, treatment authorization, or billing authorization/);
    assert.doesNotMatch(`${use.packetLabel} ${use.notice}`, /submission[- ]ready/i);
    assert.equal(packet.authorizesBilling, false);
  });
});

function queue(authorization: AuthorizationSnapshot) {
  return buildExceptionBoard({
    boundOrganizationId: ORG,
    evaluatedAt: EVALUATED_AT,
    priorAuthorizations: [{ ...authorization, documentRead: LOADED, eligibilityRead: LOADED }],
    priorAuthorizationRead: LOADED,
    vobSubjects: [],
    vobRead: LOADED,
    eligibilityReviews: [],
    eligibilityRead: LOADED,
  });
}
