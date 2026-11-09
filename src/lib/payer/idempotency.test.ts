import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { PAYER_CONFIGURATION_GATES } from "@/lib/payer/gate";
import { payerIdempotencyFingerprint, prepareDurablePayerAttempt } from "@/lib/payer/idempotency";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const NARRATIVE = "Clinical narrative ".repeat(20);

describe("durable payer idempotency boundary", () => {
  it("builds a stable fingerprint and keeps the raw field out of the result", () => {
    const first = payerIdempotencyFingerprint(["eligibility_inquiry", "REQ-OPAQUE-1"]);
    const second = payerIdempotencyFingerprint(["eligibility_inquiry", "REQ-OPAQUE-1"]);
    assert.equal(first, second);
    assert.match(first, /^[0-9a-f]{64}$/);
    assert.equal(first.includes("REQ-OPAQUE-1"), false);
    assert.notEqual(
      first,
      payerIdempotencyFingerprint(["status_inquiry", "REQ-OPAQUE-1"]),
    );
  });

  it("rejects a clinical narrative without echoing it", () => {
    assert.throws(
      () => payerIdempotencyFingerprint([NARRATIVE]),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message.includes(NARRATIVE.trim()), false);
        assert.equal(error.message.includes("Clinical"), false);
        return true;
      },
    );
  });

  it("does not permit a real payer call from the durable attempt helper", () => {
    const configuration = Object.fromEntries(PAYER_CONFIGURATION_GATES.map((gate) => [gate, true]));
    const attempt = prepareDurablePayerAttempt({
      organizationId: ORG,
      boundOrganizationId: ORG,
      role: "administrator",
      operation: "eligibility_inquiry",
      adapterId: "future-payer",
      adapterMode: "real",
      idempotencyKey: "REQ-OPAQUE-1",
      fingerprintFields: ["eligibility_inquiry", "REQ-OPAQUE-1"],
      configuration,
    });
    assert.equal(attempt.permitted, false);
    assert.equal(attempt.payerCallMade, false);
    assert.equal(attempt.decision.allowed, false);
    assert.equal(attempt.decision.reason, "real_operations_disabled");
    assert.equal(attempt.decision.submitsAuthorization, false);
    assert.equal(attempt.decision.recordsPayerDecision, false);
    assert.match(attempt.fingerprint, /^[0-9a-f]{64}$/);
  });

  it("keeps simulated adapters and the ledger migration from opening a live call", () => {
    const simulated = prepareDurablePayerAttempt({
      organizationId: ORG,
      boundOrganizationId: ORG,
      role: "manager",
      operation: "decision_retrieval",
      adapterId: "simulated-payer-decisions",
      adapterMode: "simulated",
      idempotencyKey: "REQ-OPAQUE-2",
      fingerprintFields: ["decision_retrieval", "REQ-OPAQUE-2"],
    });
    assert.equal(simulated.permitted, false);
    assert.equal(simulated.decision.reason, "simulated_adapter");

    const migration = readFileSync(
      "supabase/migrations/20261108160000_payer_idempotency_and_audit.sql",
      "utf8",
    );
    assert.match(migration, /security invoker/);
    assert.equal(migration.includes("security definer"), false);
    assert.match(migration, /payer_call_made = false/);
    assert.equal(migration.includes("grant create"), false);
  });
});
