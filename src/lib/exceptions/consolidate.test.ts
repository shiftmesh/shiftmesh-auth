import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildExceptionBoard,
  resolveClearedExceptions,
  type EligibilityReview,
  type PaExceptionCase,
  type VobSubject,
} from "@/lib/exceptions/consolidate";
import type { FactRead } from "@/lib/prior-authorization/model";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const EVALUATED_AT = "2026-11-06T20:00:00.000Z";

const LOADED: FactRead = { attempts: 1, unavailable: false, transient: false };

function documents(codes: readonly string[], status: "complete" | "missing" = "complete") {
  return codes.map((itemCode, index) => ({
    reference: `doc-${index + 1}`,
    itemCode,
    status,
  }));
}

function authorization(overrides: Partial<PaExceptionCase> = {}): PaExceptionCase {
  return {
    id: "case-1",
    organizationId: ORG,
    caseCode: "PA-5001",
    dueOn: "2026-11-01",
    serviceName: "Medication management",
    procedureCode: "99214",
    serviceOn: "2026-04-02",
    payerName: "Fictional Payer A",
    planType: "Medicaid",
    documentItems: documents(["clinical_evaluation", "diagnosis", "medication_list"]),
    eligibility: { state: "verified", status: "active", coverageReference: "coverage-1" },
    documentRead: LOADED,
    eligibilityRead: LOADED,
    queueStatus: "documentation_required",
    decision: null,
    usedUnits: null,
    ...overrides,
  };
}

function board(
  priorAuthorizations: readonly PaExceptionCase[] | null,
  extras: {
    reviews?: readonly EligibilityReview[] | null;
    subjects?: readonly VobSubject[] | null;
    vobRead?: FactRead;
    eligibilityRead?: FactRead;
    priorAuthorizationRead?: FactRead;
    evaluatedAt?: string;
  } = {},
) {
  return buildExceptionBoard({
    boundOrganizationId: ORG,
    evaluatedAt: extras.evaluatedAt ?? EVALUATED_AT,
    priorAuthorizations,
    priorAuthorizationRead: extras.priorAuthorizationRead ?? LOADED,
    vobSubjects: extras.subjects === undefined ? [] : extras.subjects,
    vobRead: extras.vobRead ?? LOADED,
    eligibilityReviews: extras.reviews === undefined ? [] : extras.reviews,
    eligibilityRead: extras.eligibilityRead ?? LOADED,
  });
}

describe("exception management", () => {
  it("deduplicates one missing fact across requirement, documentation, and packet", () => {
    const result = board([
      authorization({
        procedureCode: null,
        serviceOn: null,
        documentItems: [],
      }),
    ]);
    const keys = result.staff.map((item) => item.issueKey).sort();
    assert.deepEqual(keys, ["fact:procedure_code", "fact:service_date"]);
    const procedure = result.staff.find((item) => item.issueKey === "fact:procedure_code");
    assert.deepEqual(procedure?.audit.sources, ["case", "requirement", "packet"]);
    const serviceDate = result.staff.find((item) => item.issueKey === "fact:service_date");
    assert.ok(serviceDate?.audit.sources.includes("documentation"));
    assert.ok(serviceDate?.audit.sources.includes("packet"));
    assert.equal(result.actionableCount, 2);
    assert.equal(result.blockedCaseCount, 1);
    assert.equal(result.noHumanActionCount, 0);
  });

  it("orders verified deadlines and leaves a missing deadline unscheduled", () => {
    const result = board([
      authorization({ id: "later", caseCode: "PA-5002", dueOn: "2026-11-06", procedureCode: null }),
      authorization({ id: "none", caseCode: "PA-5003", dueOn: null, procedureCode: null }),
      authorization({ id: "overdue", caseCode: "PA-5001", dueOn: "2026-11-01", procedureCode: null }),
    ]);
    const procedure = result.staff.filter((item) => item.issueKey === "fact:procedure_code");
    assert.deepEqual(
      procedure.map((item) => [item.subjectCode, item.urgency]),
      [
        ["PA-5001", "overdue"],
        ["PA-5002", "due"],
        ["PA-5003", "unscheduled"],
      ],
    );
    assert.equal(procedure.some((item) => item.urgency === "unscheduled" && item.dueOn !== null), false);
  });

  it("keeps a transient read retry out of the staff queue", () => {
    const retry = board([
      authorization({
        documentItems: null,
        documentRead: { attempts: 1, unavailable: true, transient: true },
      }),
    ]);
    assert.equal(retry.staff.length, 0);
    assert.equal(retry.retrying.length, 1);
    assert.equal(retry.retrying[0]?.nextAction, "retry_read");
    assert.equal(retry.retrying[0]?.recordsApproval, false);
    assert.deepEqual(retry.retrying[0]?.audit.evidenceReferences, []);
    assert.doesNotMatch(retry.retrying[0]?.audit.explanation ?? "", /medication_list|approved/i);
    assert.equal(retry.noHumanActionCount, 1);
    assert.equal(retry.blockedCaseCount, 1);

    const exhausted = board([
      authorization({
        documentItems: null,
        documentRead: { attempts: 3, unavailable: true, transient: true },
      }),
    ]);
    assert.equal(exhausted.retrying.length, 0);
    assert.equal(exhausted.staff[0]?.recovery, "staff");
    assert.equal(exhausted.staff[0]?.nextAction, "review_failed_read");
    assert.match(exhausted.staff[0]?.audit.explanation ?? "", /exhausted/);
    assert.equal(exhausted.staff[0]?.submitsAuthorization, false);
    assert.doesNotMatch(exhausted.staff[0]?.audit.explanation ?? "", /\bapproved\b/i);
  });

  it("stops a permanent read failure without calling it an exhausted retry", () => {
    const result = board([
      authorization({
        documentItems: null,
        documentRead: { attempts: 1, unavailable: true, transient: false },
      }),
    ]);
    assert.equal(result.retrying.length, 0);
    assert.equal(result.staff[0]?.recovery, "staff");
    assert.equal(result.staff[0]?.attempts, 1);
    assert.match(result.staff[0]?.audit.explanation ?? "", /was not retried/);
    assert.doesNotMatch(result.staff[0]?.audit.explanation ?? "", /exhausted|still available|medication_list/);
    assert.equal(result.staff[0]?.recordsApproval, false);
  });

  it("does not turn a failed eligibility read into a missing checklist", () => {
    const result = board([
      authorization({
        eligibility: { state: "unavailable" },
        eligibilityRead: { attempts: 3, unavailable: true, transient: true },
        planType: null,
      }),
    ]);
    assert.deepEqual(
      result.staff.map((item) => item.issueKey),
      ["read:eligibility"],
    );
    assert.equal(result.staff[0]?.type, "system_failure");
    assert.equal(result.staff[0]?.recordsApproval, false);
  });

  it("sends an unsupported code to staff and does not approve it", () => {
    const result = board([authorization({ procedureCode: "99999" })]);
    assert.equal(result.staff[0]?.type, "unknown_rule");
    assert.equal(result.staff[0]?.recordsApproval, false);
    assert.equal(result.staff[0]?.authorizesBilling, false);
    assert.match(result.staff[0]?.audit.explanation ?? "", /not approval/);
  });

  it("asks staff to review a missing checklist item once", () => {
    const result = board([
      authorization({
        documentItems: [
          ...documents(["clinical_evaluation", "diagnosis"]),
          { reference: "doc-3", itemCode: "medication_list", status: "missing" },
        ],
      }),
    ]);
    assert.equal(result.staff.length, 1);
    assert.equal(result.staff[0]?.issueKey, "item:medication_list");
    assert.deepEqual(result.staff[0]?.audit.sources, ["documentation", "packet"]);
    assert.doesNotMatch(result.staff[0]?.audit.explanation ?? "", /narrative|medical necessity/i);
  });

  it("counts a ready draft as no human action", () => {
    const result = board([authorization()]);
    assert.equal(result.staff.length, 0);
    assert.equal(result.retrying.length, 0);
    assert.equal(result.blockedCaseCount, 0);
    assert.equal(result.noHumanActionCount, 1);
  });

  it("removes an exception when the missing fact is recorded", () => {
    const open = board([authorization({ procedureCode: null, serviceOn: null, documentItems: [] })]);
    const closed = board([authorization()]);
    const resolved = resolveClearedExceptions([...open.staff], [...closed.staff]);
    assert.equal(resolved.length, 2);
    assert.equal(resolved.every((item) => item.explanation === "The underlying issue is no longer present."), true);
    assert.equal(closed.noHumanActionCount, 1);
  });

  it("does not copy another organization's case into the queue", () => {
    const result = board([
      authorization({
        id: "foreign",
        organizationId: OTHER,
        caseCode: "PA-SECRET",
        procedureCode: null,
        documentItems: documents(["clinical_evaluation"], "missing"),
      }),
    ]);
    assert.equal(JSON.stringify(result).includes("PA-SECRET"), false);
    assert.equal(JSON.stringify(result).includes("clinical_evaluation"), false);
    assert.equal(result.noHumanActionCount, 0);
  });

  it("keeps an exhausted eligibility review for staff and hides no extra retry", () => {
    const result = board([], {
      reviews: [
        {
          organizationId: ORG,
          vobCaseId: "vob-1",
          vobCode: "VOB-9801",
          dueOn: null,
          reason: "Payer benefit status was pending",
          receivedAt: "2026-11-03T18:00:00.000Z",
        },
      ],
      subjects: [
        { id: "vob-1", organizationId: ORG, vobCode: "VOB-9801", dueOn: null },
        { id: "vob-2", organizationId: ORG, vobCode: "VOB-9802", dueOn: null },
      ],
    });
    assert.equal(result.staff.length, 1);
    assert.equal(result.staff[0]?.subjectCode, "VOB-9801");
    assert.equal(result.staff[0]?.urgency, "unscheduled");
    assert.equal(result.staff[0]?.attempts, 3);
    assert.equal(result.retrying.length, 0);
    assert.equal(result.noHumanActionCount, 1);
    assert.equal(result.blockedCaseCount, 1);
  });

  it("does not treat a failed queue read as an empty staff queue", () => {
    const result = board(null, {
      priorAuthorizationRead: { attempts: 3, unavailable: true, transient: true },
      reviews: null,
      eligibilityRead: { attempts: 3, unavailable: true, transient: true },
      subjects: null,
      vobRead: { attempts: 3, unavailable: true, transient: true },
    });
    assert.equal(result.sourcesIncomplete, true);
    assert.equal(result.eligibilityUnavailable, true);
    assert.equal(result.blockedCaseCount, null);
    assert.equal(result.noHumanActionCount, null);
    assert.ok(result.staff.some((item) => item.issueKey === "read:eligibility"));
    assert.equal(result.staff.every((item) => item.recordsApproval === false), true);
  });

  it("repeats the same board for the same facts", () => {
    const first = board([authorization({ procedureCode: null })]);
    const second = board([authorization({ procedureCode: null })], {
      evaluatedAt: "2026-11-06T23:10:00.000Z",
    });
    assert.equal(first.fingerprint, second.fingerprint);
    assert.deepEqual(first.staff.map((item) => item.id), second.staff.map((item) => item.id));
  });
});
