/**
 * Provider-neutral shapes for a future payer adapter.
 * This module has no network client and no real payer implementation.
 */

export const PAYER_OPERATIONS = [
  "eligibility_inquiry",
  "authorization_submission",
  "status_inquiry",
  "decision_retrieval",
] as const;

export type PayerOperation = (typeof PAYER_OPERATIONS)[number];

export const SIMULATED_PAYER_ADAPTER_IDS = [
  "simulated-payer",
  "simulated-payer-rules",
  "simulated-documentation-rules",
  "simulated-payer-decisions",
  "simulated-authorization-monitor",
] as const;

export type SimulatedPayerAdapterId = (typeof SIMULATED_PAYER_ADAPTER_IDS)[number];

export type PayerAdapterMode = "simulated" | "real";

/** A future adapter must not perform I/O from this interface. */
export type PayerAdapterDescriptor = {
  id: string;
  mode: PayerAdapterMode;
  operations: readonly PayerOperation[];
};

export type PayerRequestEnvelope = {
  organizationId: string;
  operation: PayerOperation;
  idempotencyKey: string;
  payload: Record<string, unknown>;
};

export type PayerResponseEnvelope = {
  organizationId: string;
  operation: PayerOperation;
  idempotencyKey: string;
  outcome: "approved" | "denied" | "pending" | "additional_information" | "unknown";
};
