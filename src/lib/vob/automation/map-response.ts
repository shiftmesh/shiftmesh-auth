import { isCalendarDate, type EligibilityStatus } from "@/lib/patients/coverage";
import { ELIGIBILITY_TEXT_LIMITS, type NormalizedEligibility } from "@/lib/vob/eligibility";
import type { PayerBenefitStatus, SimulatedBenefit, SimulatedEligibilityResponse } from "@/lib/vob/automation/types";

const STATUS_MAP: Record<PayerBenefitStatus, EligibilityStatus | null> = {
  active: "active",
  inactive: "inactive",
  pending: "pending",
  unknown: null,
};

export type MapFailure =
  | "no_benefit"
  | "unsupported_status"
  | "invalid_date"
  | "inverted_dates"
  | "text_too_long";

export type MapResult =
  | { ok: true; eligibility: NormalizedEligibility }
  | { ok: false; reason: MapFailure };

export function mapSimulatedResponse(response: SimulatedEligibilityResponse): MapResult {
  if (response.body.kind !== "benefit") {
    return { ok: false, reason: "no_benefit" };
  }
  return mapBenefit(response.body);
}

function mapBenefit(benefit: SimulatedBenefit): MapResult {
  const eligibilityStatus = STATUS_MAP[benefit.benefitStatus];
  if (!eligibilityStatus) {
    return { ok: false, reason: "unsupported_status" };
  }

  const effectiveOn = optionalDate(benefit.effectiveOn);
  const terminationOn = optionalDate(benefit.terminationOn);
  if (effectiveOn === undefined || terminationOn === undefined) {
    return { ok: false, reason: "invalid_date" };
  }

  const coverageStatusText = optionalText(
    benefit.coverageWording,
    ELIGIBILITY_TEXT_LIMITS.coverageStatusText,
  );
  const verificationSource = optionalText(
    benefit.verificationSource,
    ELIGIBILITY_TEXT_LIMITS.verificationSource,
  );
  const referenceNumber = optionalText(
    benefit.referenceNumber,
    ELIGIBILITY_TEXT_LIMITS.referenceNumber,
  );
  if (
    coverageStatusText === undefined ||
    verificationSource === undefined ||
    referenceNumber === undefined
  ) {
    return { ok: false, reason: "text_too_long" };
  }
  if (effectiveOn && terminationOn && terminationOn < effectiveOn) {
    return { ok: false, reason: "inverted_dates" };
  }

  return {
    ok: true,
    eligibility: {
      eligibilityStatus,
      effectiveOn,
      terminationOn,
      coverageStatusText,
      verificationSource,
      referenceNumber,
    },
  };
}

function optionalDate(value: string | null) {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return isCalendarDate(trimmed) ? trimmed : undefined;
}

function optionalText(value: string | null, maxLength: number) {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return undefined;
  }
  return trimmed.length > 0 ? trimmed : null;
}
