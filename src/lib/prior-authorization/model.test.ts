import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  approvedUnitsLabel,
  decisionLabel,
  filterPaQueue,
  hasPayerDecision,
  interpretPaQueue,
  priorAuthorizationCounts,
  queueStatusLabel,
  unitsLabel,
} from "./model.ts";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const PATIENT = "00000000-0000-4000-8000-0000000000c1";
const CASE_MISSING = "00000000-0000-4000-8000-0000000000d1";
const CASE_DENIED = "00000000-0000-4000-8000-0000000000d2";

function patient(overrides: Record<string, unknown> = {}) {
  return {
    id: PATIENT,
    organization_id: ORG,
    patient_code: "SM-1001",
    display_name: "Fictional Patient",
    program: "TMS",
    ...overrides,
  };
}

function authorizationCase(overrides: Record<string, unknown> = {}) {
  return {
    id: CASE_MISSING,
    organization_id: ORG,
    case_code: "PA-1001",
    patient_id: PATIENT,
    service_name: "TMS",
    queue_status: "documentation_required",
    current_stage: 1,
    pa_requirement: "unknown",
    due_on: "2026-12-01",
    submitted: false,
    submitted_at: null,
    priority: "normal",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

describe("prior authorization read model", () => {
  it("keeps a missing decision and missing utilization unrecorded", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [authorizationCase()],
      patients: [patient()],
      decisions: [],
      utilization: [],
      truncated: false,
    });
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.cases[0]?.decision, null);
    assert.equal(result.cases[0]?.usedUnits, null);
    assert.equal(unitsLabel(result.cases[0]?.decision?.approvedUnits ?? null), "Not recorded");
    assert.equal(unitsLabel(result.cases[0]?.usedUnits ?? null), "Not recorded");
    assert.equal(decisionLabel(null), "Not recorded");
  });

  it("shows a denial as zero approved units from the stored decision", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [authorizationCase({ id: CASE_DENIED, case_code: "PA-1002", service_name: "Spravato" })],
      patients: [patient()],
      decisions: [
        {
          id: "decision-1",
          organization_id: ORG,
          prior_authorization_case_id: CASE_DENIED,
          kind: "denied",
          decision_on: "2026-11-02",
          effective_on: null,
          expiration_on: null,
          approved_units: 0,
        },
      ],
      utilization: [
        {
          id: "use-1",
          organization_id: ORG,
          prior_authorization_case_id: CASE_DENIED,
          used_units: 0,
        },
      ],
      truncated: false,
    });
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.cases[0]?.decision?.kind, "denied");
    assert.equal(result.cases[0]?.decision?.approvedUnits, 0);
    assert.equal(result.cases[0]?.usedUnits, 0);
    assert.equal(decisionLabel(result.cases[0]?.decision ?? null), "Denied");
  });

  it("rejects a denial that stores approved units", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [authorizationCase({ id: CASE_DENIED, case_code: "PA-1002" })],
      patients: [patient()],
      decisions: [
        {
          id: "decision-1",
          organization_id: ORG,
          prior_authorization_case_id: CASE_DENIED,
          kind: "denied",
          decision_on: "2026-11-02",
          effective_on: null,
          expiration_on: null,
          approved_units: 4,
        },
      ],
      utilization: [],
      truncated: false,
    });
    assert.equal(result.ok, false);
  });

  it("drops another organization's rows", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [authorizationCase({ organization_id: OTHER })],
      patients: [patient()],
      decisions: [],
      utilization: [],
      truncated: false,
    });
    assert.equal(result.ok, false);
  });

  it("returns an empty queue without inventing a case", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [],
      patients: [],
      decisions: [],
      utilization: [],
      truncated: false,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(filterPaQueue(result.cases, "TMS"), []);
    }
  });

  it("searches patient, service, and case code", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [
        authorizationCase(),
        authorizationCase({
          id: CASE_DENIED,
          case_code: "PA-1002",
          service_name: "Medication management",
        }),
      ],
      patients: [patient()],
      decisions: [],
      utilization: [],
      truncated: false,
    });
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(filterPaQueue(result.cases, "medication").length, 1);
    assert.equal(filterPaQueue(result.cases, "PA-1001").length, 1);
    assert.equal(filterPaQueue(result.cases, "SM-1001").length, 2);
  });

  it("counts a placeholder decision with an absent decision as no current decision", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [
        authorizationCase(),
        authorizationCase({ id: CASE_DENIED, case_code: "PA-1002" }),
      ],
      patients: [patient()],
      decisions: [
        {
          id: "decision-none",
          organization_id: ORG,
          prior_authorization_case_id: CASE_DENIED,
          kind: "none",
          decision_on: null,
          effective_on: null,
          expiration_on: null,
          approved_units: 0,
        },
      ],
      utilization: [],
      truncated: false,
    });
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    const placeholder = result.cases.find((item) => item.caseCode === "PA-1002");
    assert.equal(hasPayerDecision(placeholder?.decision ?? null), false);
    assert.equal(decisionLabel(placeholder?.decision ?? null), "No decision recorded");
    assert.equal(approvedUnitsLabel(placeholder?.decision ?? null), "Not recorded");
    assert.equal(priorAuthorizationCounts(result.cases).withoutCurrentDecision, 2);
    assert.equal(priorAuthorizationCounts(result.cases).denials, 0);
  });

  it("keeps a denial denied when the workflow stage and queue status say approved", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [
        authorizationCase({
          id: CASE_DENIED,
          case_code: "PA-1002",
          queue_status: "approved",
          current_stage: 8,
        }),
      ],
      patients: [patient()],
      decisions: [
        {
          id: "decision-denied",
          organization_id: ORG,
          prior_authorization_case_id: CASE_DENIED,
          kind: "denied",
          decision_on: "2026-11-02",
          effective_on: null,
          expiration_on: null,
          approved_units: 0,
        },
      ],
      utilization: [],
      truncated: false,
    });
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    const authorization = result.cases[0];
    assert.equal(authorization?.stage, 8);
    assert.equal(authorization?.stageLabel, "Reauthorization");
    assert.equal(queueStatusLabel(authorization?.queueStatus ?? "documentation_required"), "Approved");
    assert.equal(decisionLabel(authorization?.decision ?? null), "Denied");
    assert.equal(approvedUnitsLabel(authorization?.decision ?? null), "0");
    assert.equal(priorAuthorizationCounts(result.cases).denials, 1);
    assert.equal(priorAuthorizationCounts(result.cases).withoutCurrentDecision, 0);
  });

  it("keeps a service date separate from the operational due date", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [
        authorizationCase({
          due_on: "2026-12-01",
          service_on: null,
          procedure_code: "90867",
        }),
      ],
      patients: [patient()],
      decisions: [],
      utilization: [],
      truncated: false,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.cases[0]?.dueOn, "2026-12-01");
    assert.equal(result.cases[0]?.serviceOn, null);
    assert.equal(result.cases[0]?.procedureCode, "90867");
    assert.equal(result.cases[0]?.eligibility.state, "unavailable");
  });

  it("rejects a procedure code that does not match the stored format", () => {
    const result = interpretPaQueue({
      organizationId: ORG,
      cases: [authorizationCase({ procedure_code: "tms" })],
      patients: [patient()],
      decisions: [],
      utilization: [],
      truncated: false,
    });
    assert.equal(result.ok, false);
  });
});
