import {
  ELIGIBILITY_STATUSES,
  isCalendarDate,
  type EligibilityStatus,
} from "@/lib/patients/coverage";

export type EligibilitySaveMode = "draft" | "complete";

/** Queue values that still accept eligibility edits when completed_at is null. */
export const EDITABLE_VOB_QUEUE_STATUSES = [
  "not_started",
  "in_progress",
  "needs_review",
] as const;

export const ELIGIBILITY_TEXT_LIMITS = {
  coverageStatusText: 500,
  verificationSource: 200,
  referenceNumber: 100,
} as const;

export function eligibilityCaseIsEditable(
  queueStatus: unknown,
  completedAt: string | null,
) {
  return (
    completedAt === null &&
    EDITABLE_VOB_QUEUE_STATUSES.some((status) => status === queueStatus)
  );
}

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
export function eligibilityFromFormData(
  formData: FormData,
  mode: EligibilitySaveMode,
) {
  return prepareEligibilitySave(
    {
      eligibilityStatus: formData.get("eligibilityStatus"),
      effectiveOn: formData.get("effectiveOn"),
      terminationOn: formData.get("terminationOn"),
      coverageStatusText: formData.get("coverageStatusText"),
      verificationSource: formData.get("verificationSource"),
      referenceNumber: formData.get("referenceNumber"),
    },
    mode,
  );
}

export function prepareEligibilitySave(
  input: EligibilityFieldInput,
  mode: EligibilitySaveMode,
): { ok: true; eligibility: NormalizedEligibility } | { ok: false } {
  if (!isEligibilityStatus(input.eligibilityStatus)) {
    return { ok: false };
  }

  const effectiveOn = optionalDate(input.effectiveOn);
  const terminationOn = optionalDate(input.terminationOn);
  const coverageStatusText = optionalText(
    input.coverageStatusText,
    ELIGIBILITY_TEXT_LIMITS.coverageStatusText,
  );
  const verificationSource = optionalText(
    input.verificationSource,
    ELIGIBILITY_TEXT_LIMITS.verificationSource,
  );
  const referenceNumber = optionalText(
    input.referenceNumber,
    ELIGIBILITY_TEXT_LIMITS.referenceNumber,
  );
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

function optionalText(value: unknown, maxLength: number) {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return undefined;
  }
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
