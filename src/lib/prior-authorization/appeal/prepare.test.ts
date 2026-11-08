import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildExceptionBoard, resolveClearedExceptions } from "@/lib/exceptions/consolidate";
import type { FactRead } from "@/lib/prior-authorization/model";
import { interpretPaQueue } from "@/lib/prior-authorization/model";
import { prepareAppeal, type AppealDraft } from "@/lib/prior-authorization/appeal/prepare";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const EVALUATED_AT = "2026-11-08T18:00:00.000Z";
const LOADED: FactRead = { attempts: 1, unavailable: false, transient: false };

function denial(overrides: Record<string, unknown> = {}) {
  return {
    organizationId: ORG,
    caseCode: "PA-8801",
    serviceName: "TMS",
    procedureCode: "90867",
    payerName: "Fictional Payer A",
    planType: "Commercial",
    queueStatus: "documentation_required",
    decision: {
      kind: "denied" as const,
      decisionOn: "2026-11-02",
      approvedUnits: 0,
      denialReason: { state: "structured" as const, code: "missing_information" },
    },
    documentItems: [
      { reference: "doc-1", itemCode: "clinical_evaluation", status: "complete" as const },
    ],
    ...overrides,
  };
}

function draft(overrides: Record<string, unknown> = {}, source: "stored" | "simulated" = "stored") {
  return prepareAppeal({
    source,
    boundOrganizationId: ORG,
    evaluatedAt: EVALUATED_AT,
    authorization: denial(overrides) as Parameters<typeof prepareAppeal>[0]["authorization"],
  });
}

describe("appeal drafts", () => {
  it("prepares an administrative draft from a stored denial without a deadline", () => {
    const result = draft();
    assert.equal(result.status, "ready_for_review");
    assert.equal(result.denialReasonCode, "missing_information");
    assert.equal(result.procedureCode, "90867");
    assert.equal(result.appealDeadline, null);
    assert.equal(result.deadlineSource, "not_recorded");
    assert.equal(result.medicalNecessityIncluded, false);
    assert.equal(result.signatureIncluded, false);
    assert.equal(result.submitted, false);
    assert.equal(result.establishesAuthorization, false);
    assert.equal(result.exceptions.length, 0);
    assert.equal(JSON.stringify(result).includes("2026-12-31"), false);
  });

  it("flags a missing denial reason and does not copy free text", () => {
    const absent = draft({
      decision: { kind: "denied", decisionOn: "2026-11-02", approvedUnits: 0, denialReason: { state: "absent" } },
    });
    const withheld = draft({
      decision: {
        kind: "denied",
        decisionOn: "2026-11-02",
        approvedUnits: 0,
        denialReason: { state: "withheld" },
      },
    });
    assert.equal(absent.status, "incomplete");
    assert.equal(absent.denialReasonCode, null);
    assert.equal(absent.exceptions.some((item) => item.issueKey === "appeal:denial_reason"), true);
    assert.equal(withheld.denialReasonCode, null);
    assert.match(withheld.exceptions[0]?.explanation ?? "", /was not copied/);
    assert.equal(JSON.stringify(withheld).includes("patient cannot tolerate"), false);
  });

  it("flags missing documents and conflicting records", () => {
    const missing = draft({
      documentItems: [{ reference: "doc-1", itemCode: "clinical_evaluation", status: "missing" }],
    });
    const conflict = draft({
      queueStatus: "approved",
      documentItems: [{ reference: "doc-1", itemCode: "clinical_evaluation", status: "complete" }],
    });
    assert.equal(missing.status, "incomplete");
    assert.equal(missing.exceptions.some((item) => item.issueKey === "appeal:documents"), true);
    assert.equal(conflict.exceptions.some((item) => item.issueKey === "appeal:conflict"), true);
    assert.equal(conflict.medicalNecessityIncluded, false);
  });

  it("does not start an appeal from a simulated denial or a missing decision", () => {
    const simulated = draft({}, "simulated");
    const missing = draft({ decision: null });
    assert.equal(simulated.status, "not_eligible");
    assert.equal(simulated.caseCode, "");
    assert.equal(simulated.exceptions.length, 0);
    assert.equal(missing.status, "not_eligible");
    assert.equal(missing.exceptions.length, 0);
  });

  it("does not copy another organization's denial", () => {
    const result = prepareAppeal({
      source: "stored",
      boundOrganizationId: ORG,
      evaluatedAt: EVALUATED_AT,
      authorization: denial({ organizationId: OTHER, caseCode: "PA-SECRET" }) as Parameters<
        typeof prepareAppeal
      >[0]["authorization"],
    });
    assert.equal(result.caseCode, "");
    assert.equal(result.exceptions.length, 0);
    assert.equal(JSON.stringify(result).includes("PA-SECRET"), false);
  });

  it("makes the draft unavailable when documents cannot be loaded", () => {
    const result = draft({ documentItems: null });
    assert.equal(result.status, "unavailable");
    assert.deepEqual(result.evidenceReferences, []);
    assert.equal(result.exceptions[0]?.issueKey, "appeal:unavailable");
    assert.doesNotMatch(result.exceptions[0]?.explanation ?? "", /clinical_evaluation/);
  });

  it("clears a denial-reason exception when a structured reason and documents are present", () => {
    const open = queue(draft({
      decision: { kind: "denied", decisionOn: "2026-11-02", approvedUnits: 0, denialReason: { state: "absent" } },
    }));
    const closed = queue(draft());
    const resolved = resolveClearedExceptions(open, closed);
    assert.equal(open.some((item) => item.issueKey === "appeal:denial_reason"), true);
    assert.equal(closed.some((item) => item.issueKey === "appeal:denial_reason"), false);
    assert.equal(resolved.some((item) => item.id.endsWith("appeal:denial_reason")), true);
  });

  it("does not duplicate an appeal exception", () => {
    const items = queue(draft({
      documentItems: [{ reference: "doc-1", itemCode: "clinical_evaluation", status: "missing" }],
    }));
    assert.equal(items.filter((item) => item.issueKey === "appeal:documents").length, 1);
  });

  it("withholds an unstructured denial category from the read model", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [
        {
          id: "case-1",
          organization_id: ORG,
          case_code: "PA-8801",
          patient_id: "patient-1",
          service_name: "TMS",
          queue_status: "documentation_required",
          current_stage: 1,
          pa_requirement: "unknown",
          due_on: null,
          submitted_at: null,
        },
      ],
      patients: [
        {
          id: "patient-1",
          organization_id: ORG,
          patient_code: "SM-8801",
          display_name: "Fictional Appeal Patient",
          program: "TMS",
        },
      ],
      decisions: [
        {
          id: "decision-1",
          organization_id: ORG,
          prior_authorization_case_id: "case-1",
          kind: "denied",
          decision_on: "2026-11-02",
          effective_on: null,
          expiration_on: null,
          approved_units: 0,
          denial_reason_category: "patient cannot tolerate the service",
        },
      ],
      utilization: [],
      truncated: false,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.cases[0]?.decision?.denialReason.state, "withheld");
    assert.equal(JSON.stringify(result).includes("cannot tolerate"), false);
  });
});

function queue(appeal: AppealDraft) {
  const board = buildExceptionBoard({
    boundOrganizationId: ORG,
    evaluatedAt: EVALUATED_AT,
    priorAuthorizations: [
      {
        id: "case-1",
        organizationId: ORG,
        caseCode: "PA-8801",
        dueOn: "2027-01-01",
        serviceName: "TMS",
        procedureCode: "90867",
        serviceOn: null,
        payerName: "Fictional Payer A",
        planType: "Commercial",
        documentItems: appeal.evidenceReferences.map((item) => ({
          reference: item.reference,
          itemCode: item.itemCode,
          status: item.status as "complete" | "missing" | "not_required",
        })),
        eligibility: { state: "unavailable" },
        documentRead: LOADED,
        eligibilityRead: LOADED,
        queueStatus: "documentation_required",
        decision: {
          kind: "denied",
          decisionOn: "2026-11-02",
          effectiveOn: null,
          expirationOn: "2026-12-31",
          approvedUnits: 0,
          denialReason:
            appeal.denialReasonCode === null
              ? { state: "absent" }
              : { state: "structured", code: appeal.denialReasonCode },
        },
        usedUnits: null,
      },
    ],
    priorAuthorizationRead: LOADED,
    vobSubjects: [],
    vobRead: LOADED,
    eligibilityReviews: [],
    eligibilityRead: LOADED,
  });
  return [...board.staff];
}
