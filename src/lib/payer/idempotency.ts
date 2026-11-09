import { createHash } from "node:crypto";

import type { PayerOperation } from "@/lib/payer/adapter";
import { evaluatePayerGate, type PayerGateDecision } from "@/lib/payer/gate";

const FIELD_SEPARATOR = "\u001f";

/**
 * Deterministic fingerprint for a future payer request.
 * Inputs are short opaque fields. The hash is what a ledger may store.
 */
export function payerIdempotencyFingerprint(fields: readonly string[]): string {
  if (fields.length === 0) {
    throw new Error("fingerprint requires a field");
  }
  for (const field of fields) {
    if (field.length === 0 || field.length > 128) {
      throw new Error("fingerprint field is not valid");
    }
  }
  return createHash("sha256").update(fields.join(FIELD_SEPARATOR), "utf8").digest("hex");
}

/**
 * Builds the fingerprint an operational caller would record.
 * The payer gate remains closed, so this never permits a live call.
 */
export function prepareDurablePayerAttempt(input: {
  organizationId: string;
  boundOrganizationId: string;
  role: string;
  operation: PayerOperation;
  adapterId: string;
  adapterMode: "simulated" | "real";
  idempotencyKey: string;
  fingerprintFields: readonly string[];
  configuration?: Record<string, unknown> | null;
}): {
  permitted: false;
  decision: PayerGateDecision;
  fingerprint: string;
  payerCallMade: false;
} {
  const decision = evaluatePayerGate({
    organizationId: input.organizationId,
    boundOrganizationId: input.boundOrganizationId,
    role: input.role,
    operation: input.operation,
    adapterId: input.adapterId,
    adapterMode: input.adapterMode,
    configuration: input.configuration,
    idempotencyKey: input.idempotencyKey,
  });
  return {
    permitted: false,
    decision,
    fingerprint: payerIdempotencyFingerprint(input.fingerprintFields),
    payerCallMade: false,
  };
}
