import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildExceptionBoard } from "@/lib/exceptions/consolidate";
import type { FactRead } from "@/lib/prior-authorization/model";
import { monitorAuthorization } from "@/lib/prior-authorization/monitoring/monitor";
import { REQUEST_LOCAL_DEDUPLICATION_NOTICE } from "@/lib/prior-authorization/simulated-decision/notices";
import {
  processSimulatedPayerResponses,
  type KnownAuthorizationCase,
} from "@/lib/prior-authorization/simulated-decision/process";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const CASE_ID = "00000000-0000-4000-8000-0000000000c1";
const EVALUATED_AT = "2026-11-08T18:00:00.000Z";
const LOADED: FactRead = { attempts: 1, unavailable: false, transient: false };
const KNOWN: KnownAuthorizationCase = { id: CASE_ID, caseCode: "PA-7703", organizationId: ORG };

function response(overrides: Record<string, unknown> = {}) {
  return {
    responseId: "SIM-7703-1",
    organizationId: ORG,
    caseId: CASE_ID,
    caseCode: "PA-7703",
    sequence: 1,
    receivedAt: "2026-11-08T17:00:00.000Z",
    outcome: "approved",
    serviceName: "Medication management",
    procedureCode: "99214",
    effectiveOn: "2026-04-02",
    expirationOn: "2026-12-20",
    approvedUnits: 10,
    provenance: { source: "simulated-payer", reference: "SIM-REF-7703" },
    ...overrides,
  };
}

function process(responses: readonly unknown[], ledger?: Parameters<typeof processSimulatedPayerResponses>[0]["ledger"]) {
  return processSimulatedPayerResponses({
    boundOrganizationId: ORG,
    evaluatedAt: EVALUATED_AT,
    knownCases: [KNOWN],
    responses,
    ledger,
  });
}

describe("simulated payer decisions", () => {
  it("normalizes an explicit approval without authorizing coverage", () => {
    const result = process([response()]);
    const decision = result.decisions[0];
    assert.equal(decision?.outcome, "approved");
    assert.equal(decision?.procedureCode, "99214");
    assert.equal(decision?.effectiveOn, "2026-04-02");
    assert.equal(decision?.expirationOn, "2026-12-20");
    assert.equal(decision?.approvedUnits, 10);
    assert.equal(decision?.modelVersion, "2026.1");
    assert.equal(result.authorizesTreatment, false);
    assert.equal(result.authorizesBilling, false);
    assert.equal(result.recordsStoredDecision, false);
    assert.equal(result.submitsToPayer, false);
    assert.equal(result.exceptions.length, 0);
    const stored = monitorAuthorization({
      boundOrganizationId: ORG,
      evaluatedAt: EVALUATED_AT,
      authorization: {
        organizationId: ORG,
        id: CASE_ID,
        caseCode: "PA-7703",
        serviceName: "Medication management",
        procedureCode: null,
        serviceOn: null,
        payerName: null,
        planType: null,
        queueStatus: "documentation_required",
        decision: null,
        usedUnits: null,
        documentItems: [],
        eligibility: { state: "unavailable" },
      },
    });
    assert.equal(stored.status, "unknown");
    assert.notEqual(stored.status, decision?.outcome);
  });

  it("keeps a denial, a pending response, and an information request distinct", () => {
    const denied = process([response({ outcome: "denied", approvedUnits: null, procedureCode: null, effectiveOn: null, expirationOn: null, serviceName: null })]);
    const pending = process([response({ responseId: "SIM-7703-P", outcome: "pending", approvedUnits: null, procedureCode: null, effectiveOn: null, expirationOn: null, serviceName: null })]);
    const information = process([response({ responseId: "SIM-7703-I", outcome: "additional_information", approvedUnits: null, procedureCode: null, effectiveOn: null, expirationOn: null, serviceName: null })]);
    assert.equal(denied.decisions[0]?.outcome, "denied");
    assert.equal(denied.decisions[0]?.approvedUnits, null);
    assert.equal(denied.exceptions[0]?.issueKey, "simulated:denied");
    assert.equal(pending.exceptions.length, 0);
    assert.equal(pending.decisions[0]?.outcome, "pending");
    assert.equal(information.exceptions[0]?.issueKey, "simulated:additional_information");
  });

  it("quarantines a malformed payload and does not invent an approval", () => {
    const result = process([{ outcome: "approved", approvedUnits: 99, serviceName: "Secret narrative" }]);
    assert.equal(result.decisions.length, 0);
    assert.equal(result.quarantined[0]?.reason, "malformed");
    assert.equal(JSON.stringify(result).includes("Secret narrative"), false);
    assert.equal(JSON.stringify(result).includes("99"), false);
  });

  it("replays an identical response and rejects a changed replay", () => {
    const first = process([response({ outcome: "denied", approvedUnits: null, procedureCode: null, effectiveOn: null, expirationOn: null, serviceName: null })]);
    const replay = process(
      [response({ outcome: "denied", approvedUnits: null, procedureCode: null, effectiveOn: null, expirationOn: null, serviceName: null })],
      first.ledger,
    );
    const conflict = process(
      [response({ outcome: "approved" })],
      first.ledger,
    );
    assert.deepEqual(replay.replays, ["SIM-7703-1"]);
    assert.equal(replay.decisions.length, 1);
    assert.equal(replay.exceptions.length, 1);
    assert.equal(conflict.quarantined[0]?.reason, "replay_conflict");
    assert.equal(conflict.decisions[0]?.outcome, "denied");
  });

  it("quarantines an out-of-order response and a same-sequence conflict", () => {
    const current = process([response({ sequence: 2, responseId: "SIM-7703-2" })]);
    const older = process([response({ sequence: 1 })], current.ledger);
    const conflict = process([
      response({ sequence: 3, responseId: "SIM-A", outcome: "pending", approvedUnits: null, procedureCode: null, effectiveOn: null, expirationOn: null, serviceName: null }),
      response({ sequence: 3, responseId: "SIM-B", outcome: "denied", approvedUnits: null, procedureCode: null, effectiveOn: null, expirationOn: null, serviceName: null }),
    ]);
    assert.equal(older.quarantined[0]?.reason, "out_of_order");
    assert.equal(older.decisions[0]?.responseId, "SIM-7703-2");
    assert.equal(conflict.quarantined.some((item) => item.reason === "conflicting_decision"), true);
    assert.equal(conflict.decisions.length, 1);
  });

  it("does not invent missing approval facts", () => {
    const result = process([response({ expirationOn: null })]);
    assert.equal(result.decisions.length, 0);
    assert.equal(result.quarantined[0]?.reason, "missing_facts");
    assert.equal(result.exceptions[0]?.explanation.includes("invented"), true);
    assert.equal(result.decisions.some((item) => item.approvedUnits !== null && item.approvedUnits !== undefined), false);
  });

  it("drops another organization's response without copying its case", () => {
    const result = process([response({ organizationId: OTHER, caseCode: "PA-9999", responseId: "SIM-SECRET" })]);
    assert.equal(result.decisions.length, 0);
    assert.equal(result.quarantined[0]?.reason, "cross_organization");
    assert.equal(result.quarantined[0]?.caseCode, null);
    assert.equal(JSON.stringify(result).includes("PA-9999"), false);
  });

  it("replaces a pending exception when a later response supersedes it", () => {
    const pending = process([
      response({
        responseId: "SIM-PEND",
        sequence: 1,
        outcome: "pending",
        approvedUnits: null,
        procedureCode: null,
        effectiveOn: null,
        expirationOn: null,
        serviceName: null,
      }),
    ]);
    const denied = process(
      [
        response({
          responseId: "SIM-DENY",
          sequence: 2,
          outcome: "denied",
          approvedUnits: null,
          procedureCode: null,
          effectiveOn: null,
          expirationOn: null,
          serviceName: null,
        }),
      ],
      pending.ledger,
    );
    assert.equal(pending.exceptions.length, 0);
    assert.equal(denied.decisions[0]?.outcome, "denied");
    assert.deepEqual(denied.exceptions.map((item) => item.issueKey), ["simulated:denied"]);
  });

  it("does not inherit a prior request ledger", () => {
    const first = process([response()]);
    const second = process([response()]);
    assert.equal(first.deduplicationScope, "request");
    assert.equal(second.replays.length, 0);
    assert.equal(second.decisions[0]?.disposition, "accepted");
    assert.equal(second.decisions[0]?.responseId, first.decisions[0]?.responseId);
    assert.doesNotMatch(REQUEST_LOCAL_DEDUPLICATION_NOTICE, /durable idempotency is enabled|protected across requests/i);
    assert.match(REQUEST_LOCAL_DEDUPLICATION_NOTICE, /not durable idempotency/);
    assert.match(REQUEST_LOCAL_DEDUPLICATION_NOTICE, /later request does not remember/);
  });

  it("refuses to reuse the request ledger for payer ingestion", () => {
    const first = process([response()]);
    const refused = processSimulatedPayerResponses({
      mode: "payer_ingestion",
      durableReplay: true,
      boundOrganizationId: ORG,
      evaluatedAt: EVALUATED_AT,
      knownCases: [KNOWN],
      responses: [response({ responseId: "SIM-INGEST" })],
      ledger: first.ledger,
    });
    assert.equal(refused.decisions.length, 0);
    assert.equal(refused.ledger.length, 0);
    assert.equal(refused.deduplicationScope, "unavailable");
    assert.equal(refused.quarantined[0]?.reason, "not_durable");
    assert.equal(refused.recordsStoredDecision, false);
    assert.equal(refused.authorizesTreatment, false);
    assert.equal(JSON.stringify(refused).includes("99214"), false);
  });

  it("adds a denial to the action queue and does not treat it as stored coverage", () => {
    const board = buildExceptionBoard({
      boundOrganizationId: ORG,
      evaluatedAt: EVALUATED_AT,
      priorAuthorizations: [
        {
          id: CASE_ID,
          organizationId: ORG,
          caseCode: "PA-7703",
          dueOn: "2027-06-01",
          serviceName: "Medication management",
          procedureCode: null,
          serviceOn: null,
          payerName: null,
          planType: null,
          documentItems: [],
          eligibility: { state: "unavailable" },
          documentRead: LOADED,
          eligibilityRead: LOADED,
          queueStatus: "documentation_required",
          decision: null,
          usedUnits: null,
        },
      ],
      priorAuthorizationRead: LOADED,
      vobSubjects: [],
      vobRead: LOADED,
      eligibilityReviews: [],
      eligibilityRead: LOADED,
      simulatedResponses: [
        response({
          outcome: "denied",
          approvedUnits: null,
          procedureCode: null,
          effectiveOn: null,
          expirationOn: null,
          serviceName: null,
          expirationOverride: undefined,
        }),
      ],
    });
    assert.equal(board.staff.some((item) => item.issueKey === "simulated:denied"), true);
    assert.equal(board.staff.some((item) => item.issueKey === "authorization:expired"), false);
    assert.equal(board.staff.every((item) => item.recordsApproval === false), true);
  });
});
