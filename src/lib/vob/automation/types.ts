import type { NormalizedEligibility } from "@/lib/vob/eligibility";

export const SIMULATED_PAYER_ADAPTER = "simulated-payer";

export const AUTOMATION_OUTCOMES = ["accepted", "retryable", "human_review"] as const;

export type AutomationOutcome = (typeof AUTOMATION_OUTCOMES)[number];

export type PayerBenefitStatus = "active" | "inactive" | "pending" | "unknown";

export type BenefitConfidence = "verified" | "incomplete" | "unreliable";

export type PayerRejectReason =
  | "not_found"
  | "invalid_request"
  | "payer_unavailable"
  | "timeout";

/** Fields a 271-shaped benefit response is allowed to contribute. */
export type SimulatedBenefit = {
  kind: "benefit";
  benefitStatus: PayerBenefitStatus;
  confidence: BenefitConfidence;
  effectiveOn: string | null;
  terminationOn: string | null;
  coverageWording: string | null;
  referenceNumber: string | null;
  verificationSource: string | null;
};

export type SimulatedReject = {
  kind: "reject";
  reason: PayerRejectReason;
  retryable: boolean;
};

export type SimulatedUnrecognized = {
  kind: "unrecognized_policy";
};

export type SimulatedEligibilityBody = SimulatedBenefit | SimulatedReject | SimulatedUnrecognized;

/**
 * Fictional payer response. Subscriber identifiers and credentials are not fields
 * on this type. A catalog entry is the only source of benefit values.
 */
export type SimulatedEligibilityResponse = {
  adapter: typeof SIMULATED_PAYER_ADAPTER;
  transactionId: string;
  receivedAt: string;
  organizationId: string;
  policyCode: string;
  payerName: string;
  body: SimulatedEligibilityBody;
};

export type EligibilityInquiry = {
  organizationId: string;
  vobCaseId: string;
  policyCode: string;
  transactionId: string;
};

export type AutomationDecision = {
  outcome: AutomationOutcome;
  reason: string;
  checklist: "complete" | null;
  eligibility: NormalizedEligibility | null;
};

export type AttemptRecord = {
  organizationId: string;
  vobCaseId: string;
  idempotencyKey: string;
  fingerprint: string;
  outcome: AutomationOutcome;
};

export type AutomationAuditMetadata = {
  source: "eligibility_automation";
  adapter: typeof SIMULATED_PAYER_ADAPTER;
  outcome: AutomationOutcome;
  eligibility_status?: "active" | "inactive";
};
