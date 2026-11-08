import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PAYER_CONFIGURATION_GATES, evaluatePayerGate } from "@/lib/payer/gate";

const ORG = "00000000-0000-4000-8000-0000000000a1";

function request(overrides: Record<string, unknown> = {}) {
  return evaluatePayerGate({
    organizationId: ORG,
    boundOrganizationId: ORG,
    role: "vob_pa_specialist",
    operation: "authorization_submission",
    adapterId: "future-payer",
    adapterMode: "real",
    idempotencyKey: "payer-req-1",
    ...overrides,
  });
}

function approvedConfiguration() {
  return Object.fromEntries(PAYER_CONFIGURATION_GATES.map((gate) => [gate, true]));
}

describe("real payer gate", () => {
  it("stays disabled when configuration is missing", () => {
    const result = request();
    assert.equal(result.allowed, false);
    assert.equal(result.realOperationsEnabled, false);
    assert.equal(result.reason, "missing_configuration");
    assert.equal(result.missingGates.length, PAYER_CONFIGURATION_GATES.length);
    assert.equal(result.submitsAuthorization, false);
    assert.equal(result.recordsPayerDecision, false);
    assert.equal(result.hipaaCertificationClaimed, false);
  });

  it("stays disabled when every documented gate is set", () => {
    const result = request({ configuration: approvedConfiguration() });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, "real_operations_disabled");
    assert.deepEqual(result.missingGates, []);
    assert.equal(result.authorizesTreatment, false);
    assert.equal(result.authorizesBilling, false);
  });

  it("rejects a scheduler and another organization", () => {
    assert.equal(request({ role: "scheduler" }).reason, "unauthorized_role");
    assert.equal(
      request({ organizationId: "00000000-0000-4000-8000-0000000000b2" }).reason,
      "organization_mismatch",
    );
  });

  it("does not promote a simulated adapter into a real operation", () => {
    const result = request({
      adapterId: "simulated-payer-decisions",
      adapterMode: "simulated",
      configuration: approvedConfiguration(),
    });
    assert.equal(result.reason, "simulated_adapter");
    assert.equal(result.allowed, false);
  });

  it("rejects a malformed response without copying it", () => {
    const result = request({
      configuration: approvedConfiguration(),
      response: { narrative: "patient requires the service", outcome: "approved" },
    });
    assert.equal(result.reason, "malformed_response");
    assert.equal(JSON.stringify(result).includes("patient requires"), false);
  });

  it("rejects a duplicate idempotency key", () => {
    const result = request({
      configuration: approvedConfiguration(),
      idempotencyKey: "payer-req-1",
      seenIdempotencyKeys: ["payer-req-1"],
      response: {
        organizationId: ORG,
        operation: "authorization_submission",
        idempotencyKey: "payer-req-1",
        outcome: "pending",
      },
    });
    assert.equal(result.reason, "duplicate_submission");
    assert.equal(result.submitsAuthorization, false);
  });

  it("rejects configuration that carries a secret", () => {
    const result = request({
      configuration: { ...approvedConfiguration(), api_key: "not-a-real-secret" },
    });
    assert.equal(result.reason, "secret_in_configuration");
    assert.equal(JSON.stringify(result).includes("not-a-real-secret"), false);
  });
});
