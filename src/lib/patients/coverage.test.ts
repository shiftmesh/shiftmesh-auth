import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CURRENT_COVERAGE_COLUMNS,
  ELIGIBILITY_NOTE,
  ELIGIBILITY_STATUSES,
  NOT_RECORDED,
  coverageFieldList,
  formatCoverageDate,
  formatEligibilityStatus,
  isCalendarDate,
  mapCoverageRow,
  partitionCurrentCoverages,
  readCurrentCoverages,
  type CoverageReaderClient,
  type PatientCoverage,
} from "./coverage.ts";

const ORGANIZATION_ID = "org-1";
const PATIENT_ID = "patient-1";

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "coverage-1",
    organization_id: ORGANIZATION_ID,
    patient_id: PATIENT_ID,
    payer_name: "Fictional Payer",
    plan_type: "PPO",
    coverage_rank: 1,
    eligibility_status: "active",
    effective_on: "2026-01-05",
    termination_on: "2026-12-31",
    superseded_at: null,
    member_id: "SHOULD-NOT-COPY",
    group_number: "GROUP-SECRET",
    subscriber_relationship: "self",
    ...overrides,
  };
}

function mapped(overrides: Record<string, unknown> = {}) {
  const coverage = mapCoverageRow(row(overrides), ORGANIZATION_ID, PATIENT_ID);
  assert.ok(coverage);
  return coverage;
}

describe("coverage select list", () => {
  it("requests display columns and the supersession check only", () => {
    const columns = CURRENT_COVERAGE_COLUMNS.split(",").map((column) => column.trim());
    assert.deepEqual(columns, [
      "id",
      "organization_id",
      "patient_id",
      "payer_name",
      "plan_type",
      "coverage_rank",
      "eligibility_status",
      "effective_on",
      "termination_on",
      "superseded_at",
    ]);
    assert.equal(columns.includes("member_id"), false);
    assert.equal(columns.includes("group_number"), false);
    assert.equal(columns.includes("subscriber_relationship"), false);
    assert.equal(CURRENT_COVERAGE_COLUMNS.includes("*"), false);
  });
});

describe("mapCoverageRow", () => {
  it("maps a current primary policy and drops identifier attributes", () => {
    const coverage = mapped();
    assert.equal(coverage.payerName, "Fictional Payer");
    assert.equal(coverage.planType, "PPO");
    assert.equal(coverage.coverageRank, 1);
    assert.equal(coverage.eligibilityStatus, "active");
    assert.equal(coverage.effectiveOn, "2026-01-05");
    assert.equal(coverage.terminationOn, "2026-12-31");
    const serialized = JSON.stringify(coverage);
    assert.equal(serialized.includes("SHOULD-NOT-COPY"), false);
    assert.equal(serialized.includes("GROUP-SECRET"), false);
    assert.equal(serialized.includes("subscriber"), false);
  });

  it("treats a blank plan type as not recorded", () => {
    assert.equal(mapped({ plan_type: "  " }).planType, null);
    assert.equal(mapped({ plan_type: null }).planType, null);
  });

  it("rejects superseded rows, other ranks, other tenants, and bad dates", () => {
    assert.equal(
      mapCoverageRow(row({ superseded_at: "2026-02-01T00:00:00Z" }), ORGANIZATION_ID, PATIENT_ID),
      null,
    );
    assert.equal(mapCoverageRow(row({ coverage_rank: 3 }), ORGANIZATION_ID, PATIENT_ID), null);
    assert.equal(
      mapCoverageRow(row({ organization_id: "org-2" }), ORGANIZATION_ID, PATIENT_ID),
      null,
    );
    assert.equal(
      mapCoverageRow(row({ patient_id: "patient-2" }), ORGANIZATION_ID, PATIENT_ID),
      null,
    );
    assert.equal(mapCoverageRow(row({ effective_on: "2026-02-31" }), ORGANIZATION_ID, PATIENT_ID), null);
    assert.equal(mapCoverageRow(row({ payer_name: "  " }), ORGANIZATION_ID, PATIENT_ID), null);
    assert.equal(
      mapCoverageRow(row({ eligibility_status: "approved" }), ORGANIZATION_ID, PATIENT_ID),
      null,
    );
  });
});

describe("partitionCurrentCoverages", () => {
  it("keeps one primary and one secondary", () => {
    const primary = mapped({ id: "primary", coverage_rank: 1 });
    const secondary = mapped({ id: "secondary", coverage_rank: 2, payer_name: "Second Payer" });
    assert.deepEqual(partitionCurrentCoverages([secondary, primary]), { primary, secondary });
  });

  it("allows either rank to be absent", () => {
    const secondary = mapped({ coverage_rank: 2 });
    assert.deepEqual(partitionCurrentCoverages([secondary]), {
      primary: null,
      secondary,
    });
    assert.deepEqual(partitionCurrentCoverages([]), { primary: null, secondary: null });
  });

  it("rejects two current rows of the same rank", () => {
    const first = mapped({ id: "a" });
    const second = mapped({ id: "b" });
    assert.equal(partitionCurrentCoverages([first, second]), null);
  });
});

describe("readCurrentCoverages", () => {
  function recordingClient(data: unknown, error: { message: string } | null = null) {
    const calls: { method: string; args: unknown[] }[] = [];
    const query = {
      select(columns: string) {
        calls.push({ method: "select", args: [columns] });
        return query;
      },
      eq(column: string, value: string) {
        calls.push({ method: "eq", args: [column, value] });
        return query;
      },
      is(column: string, value: null) {
        calls.push({ method: "is", args: [column, value] });
        return query;
      },
      in(column: string, values: readonly number[]) {
        calls.push({ method: "in", args: [column, values] });
        return query;
      },
      order(column: string, options: { ascending: boolean }) {
        calls.push({ method: "order", args: [column, options] });
        return Promise.resolve({ data, error });
      },
    };
    const client: CoverageReaderClient = {
      from(table: string) {
        calls.push({ method: "from", args: [table] });
        return query;
      },
    };
    return { client, calls };
  }

  it("queries current primary and secondary rows for the signed-in organization", async () => {
    const { client, calls } = recordingClient([
      row({ id: "primary", coverage_rank: 1 }),
      row({
        id: "secondary",
        coverage_rank: 2,
        payer_name: "Fictional Secondary",
        eligibility_status: "pending",
        plan_type: null,
        termination_on: null,
      }),
    ]);

    const result = await readCurrentCoverages(client, ORGANIZATION_ID, PATIENT_ID);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") {
      return;
    }
    assert.equal(result.primary?.payerName, "Fictional Payer");
    assert.equal(result.primary?.eligibilityStatus, "active");
    assert.equal(result.secondary?.payerName, "Fictional Secondary");
    assert.equal(result.secondary?.eligibilityStatus, "pending");
    assert.equal(result.secondary?.planType, null);
    assert.equal(result.secondary?.terminationOn, null);

    assert.deepEqual(
      calls.map((call) => call.method),
      ["from", "select", "eq", "eq", "is", "in", "order"],
    );
    assert.deepEqual(calls[0]?.args, ["insurance_coverages"]);
    assert.deepEqual(calls[1]?.args, [CURRENT_COVERAGE_COLUMNS]);
    assert.deepEqual(calls[2]?.args, ["organization_id", ORGANIZATION_ID]);
    assert.deepEqual(calls[3]?.args, ["patient_id", PATIENT_ID]);
    assert.deepEqual(calls[4]?.args, ["superseded_at", null]);
    assert.deepEqual(calls[5]?.args, ["coverage_rank", [1, 2]]);
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes("SHOULD-NOT-COPY"), false);
    assert.equal(serialized.includes("GROUP-SECRET"), false);
  });

  it("returns an empty pair when the patient has no current policies", async () => {
    const { client } = recordingClient([]);
    const result = await readCurrentCoverages(client, ORGANIZATION_ID, PATIENT_ID);
    assert.deepEqual(result, { status: "ok", primary: null, secondary: null });
  });

  it("returns an error when a row fails the coverage contract", async () => {
    const { client } = recordingClient([row({ coverage_rank: 3 })]);
    const result = await readCurrentCoverages(client, ORGANIZATION_ID, PATIENT_ID);
    assert.deepEqual(result, { status: "error" });
  });
});

describe("coverage display", () => {
  it("formats calendar dates without shifting the day", () => {
    assert.equal(isCalendarDate("2024-02-29"), true);
    assert.equal(isCalendarDate("2026-02-29"), false);
    assert.equal(formatCoverageDate("2026-01-05"), "Jan 5, 2026");
  });

  it("keeps the four eligibility statuses distinct from authorization approval", () => {
    const labels = ELIGIBILITY_STATUSES.map((status) => formatEligibilityStatus(status));
    assert.deepEqual(labels, ["Active", "Inactive", "Pending", "Unable to Verify"]);
    assert.equal(new Set(labels).size, labels.length);
    for (const label of labels) {
      assert.equal(/approv|authoriz/i.test(label), false);
    }
    assert.equal(/approv/i.test(ELIGIBILITY_NOTE), false);
  });

  it("shows payer, plan type, eligibility, and both dates", () => {
    const fields = coverageFieldList(
      mapped({
        plan_type: null,
        termination_on: null,
        eligibility_status: "unable_to_verify",
      }),
    );
    assert.deepEqual(
      fields.map((field) => field.label),
      ["Payer", "Plan type", "Eligibility status", "Effective date", "Termination date"],
    );
    assert.equal(fields[1]?.value, NOT_RECORDED);
    assert.equal(fields[2]?.value, "Unable to Verify");
    assert.equal(fields[4]?.value, NOT_RECORDED);
    assert.equal(fields.some((field) => /member|group|subscriber/i.test(field.label)), false);
  });

  it("does not place a member identifier on the mapped coverage type", () => {
    const coverage: PatientCoverage = mapped();
    assert.equal(Object.hasOwn(coverage, "memberId"), false);
    assert.equal(Object.hasOwn(coverage, "member_id"), false);
    assert.equal(Object.hasOwn(coverage, "groupNumber"), false);
    assert.equal(Object.hasOwn(coverage, "subscriberRelationship"), false);
  });
});
