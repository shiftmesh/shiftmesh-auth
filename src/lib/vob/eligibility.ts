import {
  ELIGIBILITY_STATUSES,
  isCalendarDate,
  type EligibilityStatus,
} from "@/lib/patients/coverage";

export type EligibilitySaveMode = "draft" | "complete";

export type NormalizedEligibility = {
  eligibilityStatus: EligibilityStatus;
  effectiveOn: string | null;
  terminationOn: string | null;
  coverageStatusText: string | null;
  verificationSource: string | null;
  referenceNumber: string | null;
};

export type EligibilityFieldInput = {
  eligibilityStatus: unknown;
  effectiveOn: unknown;
  terminationOn: unknown;
  coverageStatusText: unknown;
  verificationSource: unknown;
  referenceNumber: unknown;
};

/**
 * Draft saves any of the four eligibility findings.
 * Completion requires a verification source. Active and inactive findings also
 * require an effective date. Pending and unable to verify stay distinct from active.
 */
export function prepareEligibilitySave(
  input: EligibilityFieldInput,
  mode: EligibilitySaveMode,
): { ok: true; eligibility: NormalizedEligibility } | { ok: false } {
  if (!isEligibilityStatus(input.eligibilityStatus)) {
    return { ok: false };
  }

  const effectiveOn = optionalDate(input.effectiveOn);
  const terminationOn = optionalDate(input.terminationOn);
  const coverageStatusText = optionalText(input.coverageStatusText);
  const verificationSource = optionalText(input.verificationSource);
  const referenceNumber = optionalText(input.referenceNumber);
  if (
    effectiveOn === undefined ||
    terminationOn === undefined ||
    coverageStatusText === undefined ||
    verificationSource === undefined ||
    referenceNumber === undefined
  ) {
    return { ok: false };
  }

  if (
    effectiveOn &&
    terminationOn &&
    terminationOn < effectiveOn
  ) {
    return { ok: false };
  }

  if (mode === "complete") {
    if (!verificationSource) {
      return { ok: false };
    }
    if (
      (input.eligibilityStatus === "active" || input.eligibilityStatus === "inactive") &&
      !effectiveOn
    ) {
      return { ok: false };
    }
  }

  return {
    ok: true,
    eligibility: {
      eligibilityStatus: input.eligibilityStatus,
      effectiveOn,
      terminationOn,
      coverageStatusText,
      verificationSource,
      referenceNumber,
    },
  };
}

export function isEligibilityStatus(value: unknown): value is EligibilityStatus {
  return ELIGIBILITY_STATUSES.some((status) => status === value);
}

function optionalText(value: unknown) {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function optionalDate(value: unknown) {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return isCalendarDate(trimmed) ? trimmed : undefined;
}
