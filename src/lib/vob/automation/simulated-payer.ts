import type {
  EligibilityInquiry,
  SimulatedBenefit,
  SimulatedEligibilityResponse,
} from "@/lib/vob/automation/types";
import { SIMULATED_PAYER_ADAPTER } from "@/lib/vob/automation/types";

export const DEMO_POLICY_CODE = "FICTIONAL-E2E-ACTIVE";
export const DEMO_EFFECTIVE_ON = "2026-11-01";
export const DEMO_VERIFICATION_SOURCE = "Payer portal (demo)";
export const DEMO_COVERAGE_WORDING = "Active coverage confirmed - demo";
export const DEMO_REFERENCE = "DEMO-ELIG-001";

const ACTIVE_DEMO: SimulatedBenefit = {
  kind: "benefit",
  benefitStatus: "active",
  confidence: "verified",
  effectiveOn: DEMO_EFFECTIVE_ON,
  terminationOn: null,
  coverageWording: DEMO_COVERAGE_WORDING,
  referenceNumber: DEMO_REFERENCE,
  verificationSource: DEMO_VERIFICATION_SOURCE,
};

const CATALOG: Record<string, SimulatedEligibilityResponse["body"]> = {
  [DEMO_POLICY_CODE]: ACTIVE_DEMO,
  "FICTIONAL-E2E-INACTIVE": {
    kind: "benefit",
    benefitStatus: "inactive",
    confidence: "verified",
    effectiveOn: "2026-10-01",
    terminationOn: "2026-10-31",
    coverageWording: "Inactive coverage confirmed - demo",
    referenceNumber: "DEMO-ELIG-INACTIVE",
    verificationSource: DEMO_VERIFICATION_SOURCE,
  },
  "FICTIONAL-E2E-INCOMPLETE": {
    kind: "benefit",
    benefitStatus: "active",
    confidence: "incomplete",
    effectiveOn: null,
    terminationOn: null,
    coverageWording: null,
    referenceNumber: null,
    verificationSource: null,
  },
  "FICTIONAL-E2E-PENDING": {
    kind: "benefit",
    benefitStatus: "pending",
    confidence: "verified",
    effectiveOn: "2026-11-01",
    terminationOn: null,
    coverageWording: "Eligibility pending - demo",
    referenceNumber: "DEMO-ELIG-PENDING",
    verificationSource: DEMO_VERIFICATION_SOURCE,
  },
  "FICTIONAL-E2E-REJECT": {
    kind: "reject",
    reason: "not_found",
    retryable: false,
  },
  "FICTIONAL-E2E-TIMEOUT": {
    kind: "reject",
    reason: "timeout",
    retryable: true,
  },
};

export function inquireSimulatedPayer(
  inquiry: Pick<EligibilityInquiry, "organizationId" | "policyCode" | "transactionId">,
  receivedAt: string,
): SimulatedEligibilityResponse {
  const catalogBody = CATALOG[inquiry.policyCode];
  const body = catalogBody ?? { kind: "unrecognized_policy" as const };
  return {
    adapter: SIMULATED_PAYER_ADAPTER,
    transactionId: inquiry.transactionId,
    receivedAt,
    organizationId: inquiry.organizationId,
    policyCode: inquiry.policyCode,
    payerName: "Fictional E2E Payer",
    body,
  };
}
