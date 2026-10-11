/**
 * Current insurance coverage read model for public.insurance_coverages.
 * Display fields are payer, plan type, eligibility status, and the two policy dates.
 * member_id, group_number, and subscriber_relationship are intentionally absent.
 */

export const CURRENT_COVERAGE_COLUMNS =
  "id, organization_id, patient_id, payer_name, plan_type, coverage_rank, eligibility_status, effective_on, termination_on, superseded_at";

export const NOT_RECORDED = "Not recorded";

export const COVERAGE_EMPTY_TITLE = "No current insurance coverage is recorded";

export const COVERAGE_EMPTY_BODY =
  "This patient has no current primary or secondary policy. Prior authorization stays a separate record.";

export const PRIMARY_EMPTY_MESSAGE = "No current primary insurance is recorded.";

export const SECONDARY_EMPTY_MESSAGE = "No current secondary insurance is recorded.";

export const ELIGIBILITY_NOTE =
  "Eligibility status describes each current policy. Prior authorization stays a separate record.";

export const ELIGIBILITY_STATUSES = [
  "active",
  "inactive",
  "pending",
  "unable_to_verify",
] as const;

export type EligibilityStatus = (typeof ELIGIBILITY_STATUSES)[number];

export type CoverageRank = 1 | 2;

export type PatientCoverage = {
  id: string;
  organizationId: string;
  patientId: string;
  payerName: string;
  planType: string | null;
  coverageRank: CoverageRank;
  eligibilityStatus: EligibilityStatus;
  effectiveOn: string;
  terminationOn: string | null;
};

export type PatientCoveragePair = {
  primary: PatientCoverage | null;
  secondary: PatientCoverage | null;
};

export type PatientCoverageResult =
  | ({ status: "ok" } & PatientCoveragePair)
  | { status: "restricted" }
  | { status: "error" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

const ELIGIBILITY_LABELS: Record<EligibilityStatus, string> = {
  active: "Active",
  inactive: "Inactive",
  pending: "Pending",
  unable_to_verify: "Unable to Verify",
};

const coverageDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function isEligibilityStatus(value: unknown): value is EligibilityStatus {
  return (
    typeof value === "string" &&
    ELIGIBILITY_STATUSES.some((status) => status === value)
  );
}

export function isCalendarDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function formatEligibilityStatus(status: EligibilityStatus) {
  return ELIGIBILITY_LABELS[status];
}

export function formatCoverageDate(value: string) {
  if (!isCalendarDate(value)) {
    return "Unknown";
  }

  const [year, month, day] = value.split("-").map(Number);
  return coverageDate.format(new Date(Date.UTC(year, month - 1, day)));
}

function optionalText(value: unknown) {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Accept one current rank-1 or rank-2 row for the requested patient and organization.
 * A superseded row, another rank, or a row from another patient is rejected.
 */
export function mapCoverageRow(
  value: unknown,
  organizationId: string,
  patientId: string,
): PatientCoverage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const row = value as Record<string, unknown>;
  const id = row.id;
  const rowOrganizationId = row.organization_id;
  const rowPatientId = row.patient_id;
  const payerName = row.payer_name;
  const planType = optionalText(row.plan_type);
  const coverageRank = row.coverage_rank;
  const eligibilityStatus = row.eligibility_status;
  const effectiveOn = row.effective_on;
  const terminationOn = optionalText(row.termination_on);

  if (
    typeof id !== "string" ||
    id.length === 0 ||
    typeof rowOrganizationId !== "string" ||
    rowOrganizationId !== organizationId ||
    typeof rowPatientId !== "string" ||
    rowPatientId !== patientId ||
    typeof payerName !== "string" ||
    payerName.trim().length === 0 ||
    planType === undefined ||
    (coverageRank !== 1 && coverageRank !== 2) ||
    !isEligibilityStatus(eligibilityStatus) ||
    typeof effectiveOn !== "string" ||
    !isCalendarDate(effectiveOn) ||
    terminationOn === undefined ||
    (terminationOn !== null && !isCalendarDate(terminationOn)) ||
    row.superseded_at !== null
  ) {
    return null;
  }

  return {
    id,
    organizationId: rowOrganizationId,
    patientId: rowPatientId,
    payerName: payerName.trim(),
    planType,
    coverageRank,
    eligibilityStatus,
    effectiveOn,
    terminationOn,
  };
}

/**
 * Split current rows into primary and secondary.
 * Two current rows of the same rank are an error. The database unique index already forbids that.
 */
export function partitionCurrentCoverages(
  coverages: PatientCoverage[],
): PatientCoveragePair | null {
  let primary: PatientCoverage | null = null;
  let secondary: PatientCoverage | null = null;

  for (const coverage of coverages) {
    if (coverage.coverageRank === 1) {
      if (primary) {
        return null;
      }
      primary = coverage;
    } else {
      if (secondary) {
        return null;
      }
      secondary = coverage;
    }
  }

  return { primary, secondary };
}

type CoverageFilter = {
  eq: (column: string, value: string) => CoverageFilter;
  is: (column: string, value: null) => CoverageFilter;
  in: (column: string, values: readonly number[]) => CoverageFilter;
  order: (
    column: string,
    options: { ascending: boolean },
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

type CoverageQuery = {
  select: (columns: string) => CoverageFilter;
};

export type CoverageReaderClient = {
  from: (table: string) => CoverageQuery;
};

/**
 * Read current rank 1 and rank 2 rows for one patient in one organization.
 * Callers supply the signed-in organization. This function does not write.
 */
export async function readCurrentCoverages(
  supabase: CoverageReaderClient,
  organizationId: string,
  patientId: string,
): Promise<Extract<PatientCoverageResult, { status: "ok" | "error" }>> {
  const { data, error } = await supabase
    .from("insurance_coverages")
    .select(CURRENT_COVERAGE_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("patient_id", patientId)
    .is("superseded_at", null)
    .in("coverage_rank", [1, 2])
    .order("coverage_rank", { ascending: true });

  if (error || !Array.isArray(data)) {
    return { status: "error" };
  }

  const coverages: PatientCoverage[] = [];
  for (const row of data) {
    const coverage = mapCoverageRow(row, organizationId, patientId);
    if (!coverage) {
      return { status: "error" };
    }
    coverages.push(coverage);
  }

  const pair = partitionCurrentCoverages(coverages);
  if (!pair) {
    return { status: "error" };
  }

  return { status: "ok", primary: pair.primary, secondary: pair.secondary };
}

export function coverageFieldList(coverage: PatientCoverage) {
  return [
    { label: "Payer", value: coverage.payerName },
    { label: "Plan type", value: coverage.planType ?? NOT_RECORDED },
    {
      label: "Eligibility status",
      value: formatEligibilityStatus(coverage.eligibilityStatus),
    },
    { label: "Effective date", value: formatCoverageDate(coverage.effectiveOn) },
    {
      label: "Termination date",
      value: coverage.terminationOn
        ? formatCoverageDate(coverage.terminationOn)
        : NOT_RECORDED,
    },
  ];
}
