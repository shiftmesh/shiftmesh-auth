import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PayerRequirementAdapter, PayerRequirementRule } from "@/lib/prior-authorization/requirement/types";
import { preparePacket, prepareStoredPacket } from "@/lib/prior-authorization/packet/prepare";
import type { PacketFacts } from "@/lib/prior-authorization/packet/prepare";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const EVALUATED_AT = "2026-11-06T20:00:00.000Z";

function documents(codes: readonly string[], status: "complete" | "missing" = "complete") {
  return codes.map((itemCode, index) => ({
    reference: `doc-${index + 1}`,
    itemCode,
    status,
  }));
}

function facts(overrides: Partial<PacketFacts> = {}): PacketFacts {
  return {
    organizationId: ORG,
    caseId: "case-1",
    caseCode: "PA-5001",
    serviceName: "Medication management",
    procedureCode: "99214",
    serviceDate: "2026-04-02",
    payerName: "Fictional Payer A",
    planType: "Medicaid",
    prerequisites: [],
    documents: documents(["clinical_evaluation", "diagnosis", "medication_list"]),
    eligibility: { state: "verified", status: "active", coverageReference: "coverage-1" },
    ...overrides,
  };
}

function prepare(overrides: Partial<PacketFacts> = {}, evaluatedAt = EVALUATED_AT) {
  return preparePacket({
    boundOrganizationId: ORG,
    evaluatedAt,
    facts: facts(overrides),
  });
}

describe("prior authorization packet preparation", () => {
  it("prepares a fictional submission draft without submitting it", () => {
    const packet = prepare();
    const repeat = prepare({}, "2026-11-07T20:00:00.000Z");
    assert.equal(packet.disposition, "submission_ready");
    assert.equal(packet.submissionReady, true);
    assert.equal(packet.submitsAuthorization, false);
    assert.equal(packet.recordsApproval, false);
    assert.equal(packet.authorizesBilling, false);
    assert.equal(packet.procedureCode, "99214");
    assert.equal(packet.serviceDate, "2026-04-02");
    assert.deepEqual(packet.missingItemCodes, []);
    assert.ok(packet.evidenceReferences.includes("FP-A-EV-MM-MCAID-2026"));
    assert.ok(packet.evidenceReferences.includes("FD-EV-MM-2026"));
    assert.ok(packet.lines.some((line) => line.kind === "verified_fact" && line.value === "99214"));
    assert.ok(packet.lines.some((line) => line.kind === "simulated_rule" && line.value === "required"));
    assert.equal(packet.lines.some((line) => /medical necessity|signature|diagnosis narrative/i.test(line.value)), false);
    assert.equal(packet.audit.source, "prior-authorization-packet");
    assert.equal(packet.packetKey, repeat.packetKey);
    assert.deepEqual(packet.lines, repeat.lines);
    assert.deepEqual(packet.evidenceReferences, repeat.evidenceReferences);
  });

  it("keeps a not-required rule out of a submission draft", () => {
    const packet = prepare({ planType: "Commercial" });
    assert.equal(packet.disposition, "not_required");
    assert.equal(packet.submissionReady, false);
    assert.equal(packet.submitsAuthorization, false);
    assert.equal(packet.exception, null);
  });

  it("blocks a checklist that is missing documentation", () => {
    const packet = prepare({
      documents: [
        ...documents(["clinical_evaluation", "diagnosis"]),
        { reference: "doc-3", itemCode: "medication_list", status: "missing" },
      ],
    });
    assert.equal(packet.disposition, "blocked");
    assert.equal(packet.submissionReady, false);
    assert.equal(packet.exception, "incomplete");
    assert.deepEqual(packet.missingItemCodes, ["medication_list"]);
    assert.ok(packet.lines.some((line) => line.kind === "clinical_review" && line.value === "medication_list"));
    assert.equal(packet.lines.some((line) => line.kind === "verified_fact" && line.label === "Diagnosis"), false);
  });

  it("blocks an unknown requirement for an unsupported code", () => {
    const packet = prepare({ procedureCode: "99999" });
    assert.equal(packet.disposition, "blocked");
    assert.equal(packet.exception, "unknown");
    assert.equal(packet.submissionReady, false);
    assert.equal(packet.recordsApproval, false);
  });

  it("blocks conflicting documentation indicators", () => {
    const packet = prepare({
      documents: [
        { reference: "doc-1", itemCode: "clinical_evaluation", status: "complete" },
        { reference: "doc-2", itemCode: "clinical_evaluation", status: "missing" },
        { reference: "doc-3", itemCode: "diagnosis", status: "complete" },
        { reference: "doc-4", itemCode: "medication_list", status: "complete" },
      ],
    });
    assert.equal(packet.disposition, "blocked");
    assert.equal(packet.exception, "conflicting");
    assert.equal(packet.submissionReady, false);
  });

  it("blocks an outdated service date", () => {
    const packet = prepare({
      payerName: "Fictional Payer B",
      planType: null,
      serviceName: "TMS",
      procedureCode: "90867",
      serviceDate: "2024-06-01",
      prerequisites: ["failed medication trial"],
      documents: documents([
        "clinical_evaluation",
        "diagnosis",
        "treatment_history",
        "medication_trial",
      ]),
    });
    assert.equal(packet.disposition, "blocked");
    assert.equal(packet.exception, "outdated");
    assert.equal(packet.submissionReady, false);
  });

  it("does not turn a failed document read into missing items or a complete packet", () => {
    const packet = prepare({ documents: null });
    assert.equal(packet.disposition, "unavailable");
    assert.equal(packet.submissionReady, false);
    assert.deepEqual(packet.missingItemCodes, []);
    assert.equal(packet.exception, null);
    assert.match(packet.reason, /could not be loaded/);
    assert.doesNotMatch(packet.reason, /complete|medication_list/);
  });

  it("does not turn a failed eligibility read into a verified fact", () => {
    const packet = prepare({ eligibility: { state: "unavailable" } });
    assert.equal(packet.disposition, "unavailable");
    assert.equal(packet.submissionReady, false);
    assert.equal(packet.lines.some((line) => line.kind === "verified_fact" && line.label === "Eligibility"), false);
  });

  it("blocks inactive and unverified eligibility", () => {
    const inactive = prepare({
      eligibility: { state: "verified", status: "inactive", coverageReference: "coverage-1" },
    });
    const pending = prepare({
      eligibility: { state: "unverified", status: "pending", coverageReference: "coverage-1" },
    });
    assert.equal(inactive.disposition, "blocked");
    assert.equal(inactive.exception, "eligibility");
    assert.equal(inactive.submissionReady, false);
    assert.equal(pending.exception, "eligibility");
    assert.match(pending.reason, /not verified/);
  });

  it("blocks a stored case until procedure code and service date exist", () => {
    const packet = prepareStoredPacket(
      {
        id: "case-1",
        organizationId: ORG,
        caseCode: "PA-5001",
        serviceName: "Medication management",
        procedureCode: null,
        serviceOn: null,
        payerName: "Fictional Payer A",
        planType: "Medicaid",
        documentItems: documents(["clinical_evaluation", "diagnosis", "medication_list"]),
        eligibility: { state: "verified", status: "active", coverageReference: "coverage-1" },
      },
      EVALUATED_AT,
    );
    assert.equal(packet.disposition, "blocked");
    assert.equal(packet.exception, "incomplete");
    assert.equal(packet.submissionReady, false);
    assert.match(packet.reason, /procedure code/);
    assert.match(packet.reason, /service date/);
    assert.equal(packet.serviceDate, null);
  });

  it("does not copy another organization's document codes", () => {
    const packet = preparePacket({
      boundOrganizationId: ORG,
      evaluatedAt: EVALUATED_AT,
      facts: facts({
        organizationId: OTHER,
        documents: documents(["clinical_evaluation"]),
      }),
    });
    assert.equal(packet.disposition, "blocked");
    assert.equal(packet.exception, "unknown");
    assert.deepEqual(packet.missingItemCodes, []);
    assert.equal(JSON.stringify(packet).includes("clinical_evaluation"), false);
  });

  it("blocks conflicting simulated rules", () => {
    const rule = (answer: "required" | "not_required", id: string): PayerRequirementRule => ({
      id,
      version: "2026.1",
      payerName: "Fictional Payer A",
      planType: "Medicaid",
      serviceName: "Medication management",
      procedureCode: "99214",
      effectiveOn: "2026-01-01",
      expiresOn: null,
      prerequisites: [],
      answer,
      evidenceReference: `${id}-EV`,
    });
    const adapter: PayerRequirementAdapter = {
      id: "conflict-adapter",
      listRules: () => [rule("required", "YES"), rule("not_required", "NO")],
    };
    const packet = preparePacket({
      boundOrganizationId: ORG,
      evaluatedAt: EVALUATED_AT,
      requirementAdapter: adapter,
      facts: facts(),
    });
    assert.equal(packet.disposition, "blocked");
    assert.equal(packet.exception, "conflicting");
    assert.equal(packet.submissionReady, false);
    assert.equal(packet.recordsApproval, false);
  });
});
