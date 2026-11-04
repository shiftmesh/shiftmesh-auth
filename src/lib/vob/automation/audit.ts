import type {
  AutomationAuditMetadata,
  AutomationDecision,
  SimulatedEligibilityResponse,
} from "@/lib/vob/automation/types";
import { SIMULATED_PAYER_ADAPTER } from "@/lib/vob/automation/types";

const SENSITIVE_KEY = /member|group|subscriber|password|secret|credential|token|ssn|email/i;

export function automationAuditMetadata(decision: AutomationDecision): AutomationAuditMetadata {
  const metadata: AutomationAuditMetadata = {
    source: "eligibility_automation",
    adapter: SIMULATED_PAYER_ADAPTER,
    outcome: decision.outcome,
  };
  if (
    decision.outcome === "accepted" &&
    decision.eligibility &&
    (decision.eligibility.eligibilityStatus === "active" ||
      decision.eligibility.eligibilityStatus === "inactive")
  ) {
    metadata.eligibility_status = decision.eligibility.eligibilityStatus;
  }
  return metadata;
}

export type AutomationEvidence = {
  adapter: typeof SIMULATED_PAYER_ADAPTER;
  transactionId: string;
  receivedAt: string;
  outcome: AutomationDecision["outcome"];
  reason: string;
  eligibilityStatus: "active" | "inactive" | null;
  effectiveOn: string | null;
  terminationOn: string | null;
  coverageWording: string | null;
  verificationSource: string | null;
  referenceNumber: string | null;
};

export function automationEvidence(
  response: SimulatedEligibilityResponse,
  decision: AutomationDecision,
): AutomationEvidence {
  const accepted = decision.outcome === "accepted" ? decision.eligibility : null;
  return {
    adapter: response.adapter,
    transactionId: response.transactionId,
    receivedAt: response.receivedAt,
    outcome: decision.outcome,
    reason: decision.reason,
    eligibilityStatus:
      accepted?.eligibilityStatus === "active" || accepted?.eligibilityStatus === "inactive"
        ? accepted.eligibilityStatus
        : null,
    effectiveOn: accepted?.effectiveOn ?? null,
    terminationOn: accepted?.terminationOn ?? null,
    coverageWording: accepted?.coverageStatusText ?? null,
    verificationSource: accepted?.verificationSource ?? null,
    referenceNumber: accepted?.referenceNumber ?? null,
  };
}

/** Drops identifier and credential keys from an untrusted payload. It does not add benefit data. */
export function sanitizeEvidencePayload(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeEvidencePayload(item));
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  const sanitized: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) {
      continue;
    }
    sanitized[key] = sanitizeEvidencePayload(nested);
  }
  return sanitized;
}
