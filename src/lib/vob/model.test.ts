import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CURRENT_COVERAGE_COLUMNS } from "../patients/coverage.ts";
import {
  VOB_BALANCE_COLUMNS,
  VOB_CASE_COLUMNS,
  VOB_CHECKLIST_COLUMNS,
  VOB_EVIDENCE_COLUMNS,
  VOB_PATIENT_COLUMNS,
  assembleVobQueue,
  benefitRemainder,
  canonicalVobCode,
  checklistCompleteness,
  columnTokens,
  filterUncoveredPatients,
  filterVobPolicies,
  formatQueueStatus,
  formatRequirementAnswer,
  interpretVobQueueRows,
  interpretVobWorkspace,
  mapEvidenceRow,
  mapQueueCoverageRow,
  mapVobCaseRow,
  parseVobQueueFilters,
  policyQueueStatus,
  summarizeVobQueue,
  vobSummaryCards,
  type VobCaseRecord,
  type VobQueuePatient,
} from "./model.ts";
import { formatEligibilityStatus } from "../patients/coverage.ts";

const ORG = "org-1";

function patient(id: string, code: string, name: string, program = "Psychiatry") {
  return {
    id,
    organization_id: ORG,
    patient_code: code,
    display_name: name,
    program,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-02T00:00:00.000Z",
  };
}

function coverage(
  id: string,
  patientId: string,
  rank: number,
  payer: string,
  eligibility = "active",
) {
  return {
    id,
    organization_id: ORG,
    patient_id: patientId,
    payer_name: payer,
    plan_type: "Fictional PPO",
    coverage_rank: rank,
    eligibility_status: eligibility,
    effective_on: "2026-01-01",
    termination_on: null,
    superseded_at: null,
    member_id: `SECRET-${id}`,
    group_number: `GROUP-${id}`,
    subscriber_relationship: "self",
  };
}

function vobCase(overrides: Record<string, unknown> = {}) {
  return {
    id: "case-1",
    organization_id: ORG,
    vob_code: "VOB-1001",
    patient_id: "patient-1",
    coverage_id: "coverage-1",
    queue_status: "in_progress",
    current_stage: 3,
    priority: "high",
    owner_member_id: null,
    due_on: "2026-04-01",
    review_outcome: null,
    eligibility_status: "pending",
    eligibility_effective_on: "2026-01-01",
    eligibility_termination_on: null,
    coverage_status_text: "Fictional payer wording",
    verification_source: "Fictional portal",
    eligibility_reference_number: "REF-1",
    network_status: "in_network",
    behavioral_health_coverage: "Fictional outpatient",
    copay_amount: "25.00",
    coinsurance_percent: "20",
    deductible_amount: "1000.00",
    deductible_met_amount: null,
    oop_maximum_amount: null,
    oop_met_amount: "0",
    service_name: "Fictional IOP",
    service_coverage: "requires_review",
    referral_required: "unknown",
    pa_requirement: "unknown",
    requirement_service: null,
    requirement_source: null,
    requirement_reference_number: null,
    requirement_verified_on: null,
    opened_at: "2026-03-01T00:00:00.000Z",
    completed_at: null,
    updated_at: "2026-03-02T00:00:00.000Z",
    ...overrides,
  };
}

function queuePatient(id: string, code: string, name: string, program = "Psychiatry"): VobQueuePatient {
  return {
    id,
    organizationId: ORG,
    patientCode: code,
    displayName: name,
    program,
  };
}

const FORBIDDEN = ["member_id", "group_number", "source_notes", "subscriber_relationship"];

describe("VOB select lists", () => {
  it("omits insurance member id, group number, and evidence notes", () => {
    const lists = [
      CURRENT_COVERAGE_COLUMNS,
      VOB_PATIENT_COLUMNS,
      VOB_CASE_COLUMNS,
      VOB_CHECKLIST_COLUMNS,
      VOB_EVIDENCE_COLUMNS,
      VOB_BALANCE_COLUMNS,
    ];
    for (const list of lists) {
      const tokens = columnTokens(list);
      for (const forbidden of FORBIDDEN) {
        assert.equal(tokens.includes(forbidden), false, `${forbidden} in ${list}`);
      }
    }
    assert.equal(columnTokens(VOB_EVIDENCE_COLUMNS).includes("verified_by_member_id"), true);
  });
});

describe("queue assembly", () => {
  it("keeps one row per current policy and leaves patients without insurance separate", () => {
    const patients = [
      queuePatient("p1", "SM-1001", "Fictional Avery Quinn"),
      queuePatient("p5", "SM-1005", "Fictional Ellis Moreau", "IOP"),
      queuePatient("p10", "SM-1010", "Fictional Jules Okada", "SUD"),
    ];
    const primary = mapQueueCoverageRow(coverage("c1", "p1", 1, "Fictional Northwind Mutual"), ORG);
    const secondary = mapQueueCoverageRow(
      coverage("c5b", "p5", 2, "Fictional Birch Benefit Fund"),
      ORG,
    );
    const other = mapQueueCoverageRow(coverage("c5a", "p5", 1, "Fictional Northwind Mutual"), ORG);
    assert.ok(primary && secondary && other);
    assert.equal(JSON.stringify(primary).includes("SECRET-c1"), false);
    assert.equal("memberId" in primary, false);

    const assembled = assembleVobQueue({
      organizationId: ORG,
      patients,
      coverages: [secondary, primary, other],
      cases: [],
      ownerNames: new Map(),
    });
    assert.ok(assembled);
    assert.deepEqual(
      assembled.policies.map((policy) => [
        policy.patient.patientCode,
        policy.coverage.coverageRank,
        policy.vobCase,
      ]),
      [
        ["SM-1001", 1, null],
        ["SM-1005", 1, null],
        ["SM-1005", 2, null],
      ],
    );
    assert.deepEqual(
      assembled.uncovered.map((item) => item.patientCode),
      ["SM-1010"],
    );
    assert.equal(policyQueueStatus(assembled.policies[0]), "not_started");

    const summary = summarizeVobQueue(assembled.policies, assembled.uncovered);
    assert.equal(summary.policyCount, 3);
    assert.equal(summary.patientsWithCoverage, 2);
    assert.equal(summary.patientsWithoutCoverage, 1);
    assert.equal(summary.notStarted, 3);
    assert.equal(summary.paRequired, 0);
    const cards = vobSummaryCards(summary);
    assert.match(cards[0].supportingText, /2 unique patients/);
    assert.equal(cards[0].value, "3");
    assert.match(cards[7].supportingText, /Not prior authorization approval/);
  });

  it("attaches only the latest case for that current policy", () => {
    const mappedOlder = mapVobCaseRow(
      vobCase({
        id: "older",
        patient_id: "p1",
        vob_code: "VOB-2000",
        opened_at: "2026-01-01T00:00:00.000Z",
        queue_status: "verified",
        pa_requirement: "yes",
      }),
      ORG,
    );
    const mappedNewer = mapVobCaseRow(
      vobCase({
        id: "newer",
        patient_id: "p1",
        vob_code: "VOB-1002",
        opened_at: "2026-05-01T00:00:00.000Z",
        queue_status: "needs_review",
        pa_requirement: "unknown",
        priority: "urgent",
        owner_member_id: "member-1",
      }),
      ORG,
    );
    const tiedLower = mapVobCaseRow(
      vobCase({
        id: "tie-low",
        patient_id: "p1",
        vob_code: "VOB-1001",
        coverage_id: "coverage-2",
        opened_at: "2026-04-01T00:00:00.000Z",
      }),
      ORG,
    );
    const tiedHigher = mapVobCaseRow(
      vobCase({
        id: "tie-high",
        patient_id: "p1",
        vob_code: "VOB-1008",
        coverage_id: "coverage-2",
        opened_at: "2026-04-01T00:00:00.000Z",
        queue_status: "in_progress",
      }),
      ORG,
    );
    const historical = mapVobCaseRow(
      vobCase({
        id: "historical",
        patient_id: "p1",
        vob_code: "VOB-9000",
        coverage_id: "old-coverage",
        opened_at: "2026-06-01T00:00:00.000Z",
      }),
      ORG,
    );
    assert.ok(mappedOlder && mappedNewer && tiedLower && tiedHigher && historical);

    const first = mapQueueCoverageRow(coverage("coverage-1", "p1", 1, "Fictional Northwind"), ORG);
    const second = mapQueueCoverageRow(coverage("coverage-2", "p1", 2, "Fictional Birch"), ORG);
    assert.ok(first && second);
    const assembled = assembleVobQueue({
      organizationId: ORG,
      patients: [queuePatient("p1", "SM-1001", "Fictional Avery Quinn")],
      coverages: [first, second],
      cases: [mappedOlder, historical, mappedNewer, tiedLower, tiedHigher],
      ownerNames: new Map([["member-1", "Fictional Owner"]]),
    });
    assert.ok(assembled);
    assert.equal(assembled.policies[0].vobCase?.vobCode, "VOB-1002");
    assert.equal(assembled.policies[0].vobCase?.ownerName, "Fictional Owner");
    assert.equal(assembled.policies[1].vobCase?.vobCode, "VOB-1008");
    assert.equal(assembled.uncovered.length, 0);

    const summary = summarizeVobQueue(assembled.policies, assembled.uncovered);
    assert.equal(summary.policyCount, 2);
    assert.equal(summary.patientsWithCoverage, 1);
    assert.equal(summary.needsReview, 1);
    assert.equal(summary.inProgress, 1);
    assert.equal(summary.paRequired, 0);
    assert.equal(summary.notStarted, 0);
  });

  it("rejects a case whose patient does not match the current policy", () => {
    const mapped = mapVobCaseRow(vobCase({ patient_id: "someone-else" }), ORG);
    const row = mapQueueCoverageRow(coverage("coverage-1", "p1", 1, "Fictional Payer"), ORG);
    assert.ok(mapped && row);
    const assembled = assembleVobQueue({
      organizationId: ORG,
      patients: [queuePatient("p1", "SM-1001", "Fictional Avery Quinn")],
      coverages: [row],
      cases: [mapped],
      ownerNames: new Map(),
    });
    assert.equal(assembled, null);
  });
});

describe("search and filters", () => {
  const policies = (() => {
    const first = mapQueueCoverageRow(
      coverage("c1", "p1", 1, "Fictional Northwind Mutual", "active"),
      ORG,
    );
    const second = mapQueueCoverageRow(
      coverage("c2", "p5", 2, "Fictional Birch Benefit Fund", "unable_to_verify"),
      ORG,
    );
    const started = mapVobCaseRow(
      vobCase({
        coverage_id: "c1",
        patient_id: "p1",
        queue_status: "verified",
        priority: "normal",
        pa_requirement: "yes",
        vob_code: "VOB-1001",
      }),
      ORG,
    );
    assert.ok(first && second && started);
    const assembled = assembleVobQueue({
      organizationId: ORG,
      patients: [
        queuePatient("p1", "SM-1001", "Fictional Avery Quinn", "Psychiatry"),
        queuePatient("p5", "SM-1005", "Fictional Ellis Moreau", "IOP"),
      ],
      coverages: [first, second],
      cases: [started],
      ownerNames: new Map(),
    });
    assert.ok(assembled);
    return assembled;
  })();

  it("searches name, code, program, payer, and VOB code", () => {
    assert.equal(filterVobPolicies(policies.policies, parseVobQueueFilters({ q: "ellis" })).length, 1);
    assert.equal(filterVobPolicies(policies.policies, parseVobQueueFilters({ q: "SM-1001" })).length, 1);
    assert.equal(filterVobPolicies(policies.policies, parseVobQueueFilters({ q: "iop" })).length, 1);
    assert.equal(filterVobPolicies(policies.policies, parseVobQueueFilters({ q: "birch" })).length, 1);
    assert.equal(filterVobPolicies(policies.policies, parseVobQueueFilters({ q: "VOB-1001" })).length, 1);
    assert.deepEqual(
      filterUncoveredPatients(
        [queuePatient("p10", "SM-1010", "Fictional Jules Okada", "SUD")],
        "jules",
      ).map((item) => item.patientCode),
      ["SM-1010"],
    );
  });

  it("treats a policy without a case as Not Started and ignores invalid filters", () => {
    const notStarted = filterVobPolicies(
      policies.policies,
      parseVobQueueFilters({ status: "not_started" }),
    );
    assert.equal(notStarted.length, 1);
    assert.equal(notStarted[0].coverage.id, "c2");
    assert.equal(notStarted[0].vobCase, null);

    const urgent = filterVobPolicies(
      policies.policies,
      parseVobQueueFilters({ priority: "urgent" }),
    );
    assert.equal(urgent.length, 0);

    const normal = filterVobPolicies(
      policies.policies,
      parseVobQueueFilters({ priority: "normal" }),
    );
    assert.equal(normal.length, 1);
    assert.equal(normal[0].vobCase?.vobCode, "VOB-1001");

    const ignored = parseVobQueueFilters({ status: "approved", priority: "blocked", q: "  avery  " });
    assert.equal(ignored.status, null);
    assert.equal(ignored.priority, null);
    assert.equal(filterVobPolicies(policies.policies, ignored).length, 1);

    const summary = summarizeVobQueue(policies.policies, []);
    assert.equal(summary.policyCount, 2);
    assert.equal(summary.patientsWithCoverage, 2);
    assert.equal(summary.verified, 1);
    assert.equal(summary.notStarted, 1);
    assert.equal(summary.paRequired, 1);
    assert.equal(summary.unableToVerify, 0);
  });
});

describe("eligibility and prior authorization stay separate", () => {
  it("does not relabel unable to verify or a PA requirement as approval", () => {
    assert.equal(formatEligibilityStatus("unable_to_verify"), "Unable to Verify");
    assert.equal(formatEligibilityStatus("inactive"), "Inactive");
    assert.notEqual(
      formatEligibilityStatus("unable_to_verify"),
      formatEligibilityStatus("inactive"),
    );
    assert.equal(formatQueueStatus("unable_to_verify"), "Unable to Verify");
    assert.equal(formatRequirementAnswer("yes"), "Yes");
    assert.equal(formatRequirementAnswer("no"), "No");
    assert.equal(formatRequirementAnswer("unknown"), "Unknown");
    for (const answer of ["yes", "no", "unknown"] as const) {
      assert.doesNotMatch(formatRequirementAnswer(answer), /approv|authoriz/i);
    }
  });

  it("keeps an unverified benefit remainder empty", () => {
    assert.equal(benefitRemainder(1000, null), null);
    assert.equal(benefitRemainder(null, 0), null);
    assert.equal(benefitRemainder(1000, 400), 600);
    assert.equal(benefitRemainder(1000, 1000), 0);
    const mapped = mapVobCaseRow(vobCase(), ORG);
    assert.ok(mapped);
    assert.equal(mapped.copayAmount, 25);
    assert.equal(mapped.deductibleMetAmount, null);
    assert.equal(benefitRemainder(mapped.deductibleAmount, mapped.deductibleMetAmount), null);
    assert.equal(checklistCompleteness([]), null);
    assert.equal(
      checklistCompleteness([
        { status: "complete" },
        { status: "missing" },
      ]),
      50,
    );
  });
});

describe("workspace interpretation", () => {
  it("rejects unknown codes and missing cases", () => {
    assert.equal(canonicalVobCode("vob-1001"), "VOB-1001");
    assert.equal(canonicalVobCode(" SM-1001 "), null);
    assert.equal(canonicalVobCode("VOB-"), null);
    const missing = interpretVobWorkspace({
      organizationId: ORG,
      vobCode: "VOB-1001",
      caseRow: null,
      caseError: null,
      patientRow: null,
      patientError: null,
      coverageRow: null,
      coverageError: null,
      checklistRows: [],
      checklistError: null,
      evidenceRows: [],
      evidenceError: null,
      balanceRow: null,
      balanceError: null,
      memberRows: [],
      memberError: null,
    });
    assert.equal(missing.status, "not-found");
  });

  it("builds a workspace without copying evidence notes", () => {
    const evidence = mapEvidenceRow(
      {
        id: "evidence-1",
        organization_id: ORG,
        vob_case_id: "case-1",
        method: "phone",
        verified_by_member_id: "member-2",
        verified_at: "2026-03-03T00:00:00.000Z",
        payer_representative: "Fictional Rep",
        reference_number: "REF-9",
        source_notes: "DO NOT COPY THIS NOTE",
        created_at: "2026-03-03T00:00:00.000Z",
      },
      ORG,
      "case-1",
    );
    assert.ok(evidence);
    assert.equal(JSON.stringify(evidence).includes("DO NOT COPY"), false);
    assert.equal("sourceNotes" in evidence, false);

    const result = interpretVobWorkspace({
      organizationId: ORG,
      vobCode: "VOB-1001",
      caseRow: vobCase({ pa_requirement: "yes", eligibility_status: "unable_to_verify" }),
      caseError: null,
      patientRow: patient("patient-1", "SM-1001", "Fictional Avery Quinn"),
      patientError: null,
      coverageRow: {
        ...coverage("coverage-1", "patient-1", 1, "Fictional Northwind Mutual", "active"),
        superseded_at: "2026-02-01T00:00:00.000Z",
      },
      coverageError: null,
      checklistRows: [
        {
          id: "item-2",
          organization_id: ORG,
          vob_case_id: "case-1",
          item_code: "benefits",
          label: "Benefits",
          status: "missing",
          sort_order: 2,
        },
        {
          id: "item-1",
          organization_id: ORG,
          vob_case_id: "case-1",
          item_code: "eligibility",
          label: "Eligibility",
          status: "complete",
          sort_order: 1,
        },
      ],
      checklistError: null,
      evidenceRows: [
        {
          id: "evidence-1",
          organization_id: ORG,
          vob_case_id: "case-1",
          method: "phone",
          verified_by_member_id: "member-2",
          verified_at: "2026-03-03T00:00:00.000Z",
          payer_representative: "Fictional Rep",
          reference_number: "REF-9",
          source_notes: "DO NOT COPY THIS NOTE",
          created_at: "2026-03-03T00:00:00.000Z",
        },
      ],
      evidenceError: null,
      balanceRow: {
        organization_id: ORG,
        vob_case_id: "case-1",
        deductible_remaining_amount: null,
        oop_remaining_amount: "10.00",
      },
      balanceError: null,
      memberRows: [
        {
          id: "member-2",
          organization_id: ORG,
          profiles: { display_name: "Fictional Verifier" },
        },
      ],
      memberError: null,
    });

    assert.equal(result.status, "ok");
    if (result.status !== "ok") {
      return;
    }
    assert.equal(result.workspace.coverage.eligibilityStatus, "active");
    assert.equal(result.workspace.vobCase.eligibilityStatus, "unable_to_verify");
    assert.equal(result.workspace.vobCase.paRequirement, "yes");
    assert.equal(result.workspace.coverage.superseded, true);
    assert.equal(result.workspace.deductibleRemaining, null);
    assert.equal(result.workspace.oopRemaining, 10);
    assert.deepEqual(
      result.workspace.checklist.map((item) => item.itemCode),
      ["eligibility", "benefits"],
    );
    assert.equal(result.workspace.evidence[0].verifiedByName, "Fictional Verifier");
    assert.equal(JSON.stringify(result.workspace).includes("DO NOT COPY"), false);
    assert.equal(JSON.stringify(result.workspace).includes("SECRET-coverage-1"), false);
  });

  it("returns an error when the database result failed", () => {
    const failed = interpretVobQueueRows({
      organizationId: ORG,
      patients: [],
      patientsError: { message: "unavailable" },
      coverages: [],
      coveragesError: null,
      cases: [],
      casesError: null,
      members: [],
      membersError: null,
      truncated: false,
    });
    assert.equal(failed.status, "error");
  });
});

describe("case mapping", () => {
  it("rejects a row from another organization", () => {
    assert.equal(mapVobCaseRow(vobCase({ organization_id: "other-org" }), ORG), null);
    const mapped: VobCaseRecord | null = mapVobCaseRow(vobCase(), ORG);
    assert.equal(mapped?.queueStatus, "in_progress");
    assert.equal(mapped?.currentStage, 3);
  });
});
