import {
  PAYER_OPERATIONS,
  SIMULATED_PAYER_ADAPTER_IDS,
  type PayerOperation,
  type PayerResponseEnvelope,
} from "@/lib/payer/adapter";

/**
 * Real payer calls are hard-disabled in this milestone.
 * Configuration cannot turn them on. Merging this code does not approve
 * migrations, credentials, payer connections, PHI processing, or deployment.
 */
export const REAL_PAYER_OPERATIONS_ENABLED = false as const;

export const HIPAA_CERTIFICATION_CLAIMED = false as const;

export const OPERATIONAL_APPROVALS_NOT_GRANTED_BY_MERGE = [
  "apply_database_migrations",
  "configure_credentials",
  "connect_payers",
  "process_phi",
  "deploy",
] as const;

export const PAYER_CONFIGURATION_GATES = [
  "baaExecuted",
  "securityRiskAssessmentCurrent",
  "incidentResponseAssigned",
  "retentionPolicyApproved",
  "accessReviewScheduled",
  "secretsInManager",
  "migrationApproval",
  "credentialApproval",
  "phiProcessingApproval",
  "deployApproval",
] as const;

export type PayerConfigurationGate = (typeof PAYER_CONFIGURATION_GATES)[number];

const OPERATIONAL_ROLES = new Set(["administrator", "manager", "vob_pa_specialist"]);
const RESPONSE_OUTCOMES = new Set([
  "approved",
  "denied",
  "pending",
  "additional_information",
  "unknown",
]);
const SECRET_MARKERS = ["secret", "password", "token", "api_key", "apikey", "private_key"];

export type PayerGateDecision = {
  allowed: false;
  realOperationsEnabled: false;
  hipaaCertificationClaimed: false;
  reason:
    | "unauthorized_role"
    | "organization_mismatch"
    | "simulated_adapter"
    | "malformed_response"
    | "duplicate_submission"
    | "missing_configuration"
    | "secret_in_configuration"
    | "real_operations_disabled";
  missingGates: readonly PayerConfigurationGate[];
  recordsPayerDecision: false;
  submitsAuthorization: false;
  authorizesTreatment: false;
  authorizesBilling: false;
};

export function evaluatePayerGate(input: {
  organizationId: string;
  boundOrganizationId: string;
  role: string;
  operation: string;
  adapterId: string;
  adapterMode: "simulated" | "real";
  configuration?: Record<string, unknown> | null;
  response?: unknown;
  idempotencyKey?: string;
  seenIdempotencyKeys?: readonly string[];
}): PayerGateDecision {
  const base = {
    allowed: false as const,
    realOperationsEnabled: REAL_PAYER_OPERATIONS_ENABLED,
    hipaaCertificationClaimed: HIPAA_CERTIFICATION_CLAIMED,
    missingGates: missingConfigurationGates(input.configuration),
    recordsPayerDecision: false as const,
    submitsAuthorization: false as const,
    authorizesTreatment: false as const,
    authorizesBilling: false as const,
  };
  if (!OPERATIONAL_ROLES.has(input.role)) {
    return { ...base, reason: "unauthorized_role" };
  }
  if (!input.boundOrganizationId || input.organizationId !== input.boundOrganizationId) {
    return { ...base, reason: "organization_mismatch" };
  }
  if (input.adapterMode === "simulated" || isSimulatedAdapter(input.adapterId)) {
    return { ...base, reason: "simulated_adapter" };
  }
  if (input.response !== undefined && !isWellFormedResponse(input.response, input)) {
    return { ...base, reason: "malformed_response" };
  }
  if (
    input.idempotencyKey &&
    input.seenIdempotencyKeys?.includes(input.idempotencyKey)
  ) {
    return { ...base, reason: "duplicate_submission" };
  }
  if (configurationContainsSecret(input.configuration)) {
    return { ...base, reason: "secret_in_configuration" };
  }
  if (base.missingGates.length > 0 || !isPayerOperation(input.operation)) {
    return { ...base, reason: "missing_configuration" };
  }
  return { ...base, reason: "real_operations_disabled" };
}

function isSimulatedAdapter(adapterId: string) {
  return SIMULATED_PAYER_ADAPTER_IDS.some((id) => id === adapterId);
}

function isPayerOperation(operation: string): operation is PayerOperation {
  return PAYER_OPERATIONS.some((item) => item === operation);
}

function isWellFormedResponse(response: unknown, input: { organizationId: string; operation: string; idempotencyKey?: string }) {
  if (!response || typeof response !== "object" || Array.isArray(response)) return false;
  const record = response as Partial<PayerResponseEnvelope>;
  return (
    record.organizationId === input.organizationId &&
    record.operation === input.operation &&
    typeof record.idempotencyKey === "string" &&
    record.idempotencyKey.length > 0 &&
    record.idempotencyKey === input.idempotencyKey &&
    typeof record.outcome === "string" &&
    RESPONSE_OUTCOMES.has(record.outcome)
  );
}

function missingConfigurationGates(configuration: Record<string, unknown> | null | undefined) {
  if (!configuration) return [...PAYER_CONFIGURATION_GATES];
  return PAYER_CONFIGURATION_GATES.filter((gate) => configuration[gate] !== true);
}

function configurationContainsSecret(configuration: Record<string, unknown> | null | undefined) {
  if (!configuration) return false;
  return Object.entries(configuration).some(([key, value]) => {
    if (PAYER_CONFIGURATION_GATES.some((gate) => gate === key) && typeof value === "boolean") {
      return false;
    }
    const normalized = key.toLowerCase().replace(/[^a-z0-9_]/g, "");
    return SECRET_MARKERS.some((marker) => normalized.includes(marker));
  });
}
