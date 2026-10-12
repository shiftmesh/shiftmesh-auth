/**
 * Read-only Verification of Benefits queue and workspace model.
 * One queue row is one current primary or secondary policy.
 * A policy with no vob_cases row stays Not Started and has no workspace.
 * Insurance member_id, group_number, and evidence source_notes are never copied.
 */

import {
  ELIGIBILITY_STATUSES,
  NOT_RECORDED,
  formatCoverageDate,
  isCalendarDate,
  mapCoverageRow,
  type EligibilityStatus,
  type PatientCoverage,
} from "@/lib/patients/coverage";

export const VOB_LIST_LIMIT = 1000;

export const VOB_PATIENT_COLUMNS =
  "id, organization_id, patient_code, display_name, program, created_at, updated_at";

export const VOB_CASE_COLUMNS = [
  "id",
  "organization_id",
  "vob_code",
  "patient_id",
  "coverage_id",
  "queue_status",
  "current_stage",
  "priority",
  "owner_member_id",
  "due_on",
  "review_outcome",
  "eligibility_status",
  "eligibility_effective_on",
  "eligibility_termination_on",
  "coverage_status_text",
  "verification_source",
  "eligibility_reference_number",
  "network_status",
  "behavioral_health_coverage",
  "copay_amount",
  "coinsurance_percent",
  "deductible_amount",
  "deductible_met_amount",
  "oop_maximum_amount",
  "oop_met_amount",
  "service_name",
  "service_coverage",
  "referral_required",
  "pa_requirement",
  "requirement_service",
  "requirement_source",
  "requirement_reference_number",
  "requirement_verified_on",
  "opened_at",
  "completed_at",
  "updated_at",
].join(", ");

export const VOB_CHECKLIST_COLUMNS =
  "id, organization_id, vob_case_id, item_code, label, status, sort_order";

export const VOB_EVIDENCE_COLUMNS =
  "id, organization_id, vob_case_id, method, verified_by_member_id, verified_at, payer_representative, reference_number, created_at";

export const VOB_BALANCE_COLUMNS =
  "organization_id, vob_case_id, deductible_remaining_amount, oop_remaining_amount";

export const VOB_QUEUE_STATUSES = [
  "not_started",
  "in_progress",
  "needs_review",
  "verified",
  "unable_to_verify",
] as const;

export type VobQueueStatus = (typeof VOB_QUEUE_STATUSES)[number];

export const VOB_PRIORITIES = ["critical", "urgent", "high", "normal"] as const;

export type VobPriority = (typeof VOB_PRIORITIES)[number];

export const VOB_STAGE_IDS = [1, 2, 3, 4, 5, 6] as const;

export type VobStageId = (typeof VOB_STAGE_IDS)[number];

export const REQUIREMENT_ANSWERS = ["yes", "no", "unknown"] as const;

export type RequirementAnswer = (typeof REQUIREMENT_ANSWERS)[number];

export const REVIEW_OUTCOMES = ["ready_to_complete", "needs_review", "blocked"] as const;

export type VobReviewOutcome = (typeof REVIEW_OUTCOMES)[number];

export const NETWORK_STATUSES = ["in_network", "out_of_network", "unknown"] as const;

export type NetworkStatus = (typeof NETWORK_STATUSES)[number];

export const SERVICE_COVERAGES = ["covered", "not_covered", "requires_review"] as const;

export type ServiceCoverage = (typeof SERVICE_COVERAGES)[number];

export const CHECKLIST_STATES = ["complete", "missing", "needs_review"] as const;

export type ChecklistState = (typeof CHECKLIST_STATES)[number];

export const VERIFICATION_METHODS = [
  "payer_portal",
  "phone",
  "electronic_eligibility",
  "other",
] as const;

export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];

const QUEUE_STATUS_LABELS: Record<VobQueueStatus, string> = {
  not_started: "Not Started",
  in_progress: "In Progress",
  needs_review: "Needs Review",
  verified: "Verified",
  unable_to_verify: "Unable to Verify",
};

const PRIORITY_LABELS: Record<VobPriority, string> = {
  critical: "Critical",
  urgent: "Urgent",
  high: "High",
  normal: "Normal",
};

const REQUIREMENT_LABELS: Record<RequirementAnswer, string> = {
  yes: "Yes",
  no: "No",
  unknown: "Unknown",
};

const REVIEW_LABELS: Record<VobReviewOutcome, string> = {
  ready_to_complete: "Ready to complete",
  needs_review: "Needs review",
  blocked: "Blocked",
};

const NETWORK_LABELS: Record<NetworkStatus, string> = {
  in_network: "In network",
  out_of_network: "Out of network",
  unknown: "Unknown",
};

const SERVICE_COVERAGE_LABELS: Record<ServiceCoverage, string> = {
  covered: "Covered",
  not_covered: "Not covered",
  requires_review: "Requires review",
};

const CHECKLIST_LABELS: Record<ChecklistState, string> = {
  complete: "Complete",
  missing: "Missing",
  needs_review: "Needs Review",
};

const METHOD_LABELS: Record<VerificationMethod, string> = {
  payer_portal: "Payer portal",
  phone: "Phone",
  electronic_eligibility: "Electronic eligibility",
  other: "Other",
};

export type VobQueuePatient = {
  id: string;
  organizationId: string;
  patientCode: string;
  displayName: string;
  program: string;
};

export type VobCaseRecord = {
  id: string;
  organizationId: string;
  vobCode: string;
  patientId: string;
  coverageId: string;
  queueStatus: VobQueueStatus;
  currentStage: VobStageId;
  priority: VobPriority;
  ownerMemberId: string | null;
  dueOn: string | null;
  reviewOutcome: VobReviewOutcome | null;
  eligibilityStatus: EligibilityStatus;
  eligibilityEffectiveOn: string | null;
  eligibilityTerminationOn: string | null;
  coverageStatusText: string | null;
  verificationSource: string | null;
  eligibilityReferenceNumber: string | null;
  networkStatus: NetworkStatus | null;
  behavioralHealthCoverage: string | null;
  copayAmount: number | null;
  coinsurancePercent: number | null;
  deductibleAmount: number | null;
  deductibleMetAmount: number | null;
  oopMaximumAmount: number | null;
  oopMetAmount: number | null;
  serviceName: string | null;
  serviceCoverage: ServiceCoverage | null;
  referralRequired: RequirementAnswer;
  paRequirement: RequirementAnswer;
  requirementService: string | null;
  requirementSource: string | null;
  requirementReferenceNumber: string | null;
  requirementVerifiedOn: string | null;
  openedAt: string;
  completedAt: string | null;
  updatedAt: string;
};

export type VobQueueCase = VobCaseRecord & { ownerName: string | null };

export type VobQueuePolicy = {
  patient: VobQueuePatient;
  coverage: PatientCoverage;
  vobCase: VobQueueCase | null;
};

export type VobChecklistRecord = {
  id: string;
  organizationId: string;
  vobCaseId: string;
  itemCode: string;
  label: string;
  status: ChecklistState;
  sortOrder: number;
};

export type VobEvidenceRecord = {
  id: string;
  organizationId: string;
  vobCaseId: string;
  method: VerificationMethod;
  verifiedByMemberId: string;
  verifiedByName: string | null;
  verifiedAt: string;
  payerRepresentative: string | null;
  referenceNumber: string | null;
};

export type VobLinkedCoverage = Omit<PatientCoverage, "coverageRank"> & {
  coverageRank: number;
  superseded: boolean;
};

export type VobBenefitRemainder = {
  deductibleRemaining: number | null;
  oopRemaining: number | null;
};

export type VobWorkspace = {
  patient: VobQueuePatient;
  coverage: VobLinkedCoverage;
  vobCase: VobQueueCase;
  checklist: VobChecklistRecord[];
  evidence: VobEvidenceRecord[];
  deductibleRemaining: number | null;
  oopRemaining: number | null;
};

export type VobQueueFilters = {
  query: string;
  status: VobQueueStatus | null;
  priority: VobPriority | null;
};

export type VobQueueSummary = {
  policyCount: number;
  patientsWithCoverage: number;
  patientsWithoutCoverage: number;
  notStarted: number;
  inProgress: number;
  needsReview: number;
  verified: number;
  unableToVerify: number;
  paRequired: number;
};

export type VobSummaryCard = {
  id: string;
  label: string;
  value: string;
  supportingText: string;
  tone: "neutral" | "attention" | "warning" | "positive" | "negative";
};

export type VobQueueData = {
  policies: VobQueuePolicy[];
  uncovered: VobQueuePatient[];
  truncated: boolean;
};

export type VobQueueListResult =
  | ({ status: "ok" } & VobQueueData)
  | { status: "restricted" }
  | { status: "error" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

export type VobWorkspaceResult =
  | { status: "ok"; workspace: VobWorkspace }
  | { status: "not-found" }
  | { status: "restricted" }
  | { status: "error" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

const moneyFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const percentFormat = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

function asRecord(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function embeddedRecord(value: unknown) {
  if (Array.isArray(value)) {
    return asRecord(value[0]);
  }
  return asRecord(value);
}

function oneOf<T extends string>(values: readonly T[], value: unknown) {
  return values.find((item) => item === value);
}

function stageId(value: unknown) {
  return VOB_STAGE_IDS.find((stage) => stage === value);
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

function requiredText(value: unknown) {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function optionalCalendarDate(value: unknown) {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string" || !isCalendarDate(value)) {
    return undefined;
  }
  return value;
}

function requiredTimestamp(value: unknown) {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    return undefined;
  }
  return value;
}

function optionalTimestamp(value: unknown) {
  if (value === null) {
    return null;
  }
  return requiredTimestamp(value);
}

function optionalNumber(value: unknown, minimum: number, maximum?: number) {
  if (value === null) {
    return null;
  }

  let parsed: number;
  if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) {
    parsed = Number(value);
  } else {
    return undefined;
  }

  if (!Number.isFinite(parsed) || parsed < minimum) {
    return undefined;
  }
  if (maximum !== undefined && parsed > maximum) {
    return undefined;
  }
  return parsed;
}

function optionalMemberId(value: unknown) {
  if (value === null) {
    return null;
  }
  return requiredText(value);
}

export function columnTokens(selectList: string) {
  return selectList.split(",").map((part) => part.trim().split(/\s+/)[0] ?? "");
}

export function canonicalVobCode(rawCode: string) {
  const match = /^VOB-([0-9]+)$/i.exec(rawCode.trim());
  if (!match) {
    return null;
  }
  return `VOB-${match[1]}`;
}

export function normalizeVobSearch(value: string | undefined) {
  if (!value) {
    return "";
  }
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 80);
}

export function parseVobQueueFilters(input: {
  q?: string;
  status?: string;
  priority?: string;
}): VobQueueFilters {
  return {
    query: normalizeVobSearch(input.q),
    status: oneOf(VOB_QUEUE_STATUSES, input.status) ?? null,
    priority: oneOf(VOB_PRIORITIES, input.priority) ?? null,
  };
}

export function vobFiltersActive(filters: VobQueueFilters) {
  return filters.query.length > 0 || filters.status !== null || filters.priority !== null;
}

export function formatQueueStatus(status: VobQueueStatus) {
  return QUEUE_STATUS_LABELS[status];
}

export function formatVobPriority(priority: VobPriority) {
  return PRIORITY_LABELS[priority];
}

export function formatRequirementAnswer(answer: RequirementAnswer) {
  return REQUIREMENT_LABELS[answer];
}

export function formatReviewOutcome(outcome: VobReviewOutcome) {
  return REVIEW_LABELS[outcome];
}

export function formatNetworkStatus(status: NetworkStatus) {
  return NETWORK_LABELS[status];
}

export function formatServiceCoverage(coverage: ServiceCoverage) {
  return SERVICE_COVERAGE_LABELS[coverage];
}

export function formatChecklistState(status: ChecklistState) {
  return CHECKLIST_LABELS[status];
}

export function formatVerificationMethod(method: VerificationMethod) {
  return METHOD_LABELS[method];
}

export function formatCoverageRank(rank: number) {
  if (rank === 1) {
    return "Primary";
  }
  if (rank === 2) {
    return "Secondary";
  }
  return `Rank ${rank}`;
}

export function formatOptionalText(value: string | null) {
  return value && value.trim().length > 0 ? value : NOT_RECORDED;
}

export function formatMoney(value: number | null) {
  if (value === null) {
    return NOT_RECORDED;
  }
  return moneyFormat.format(value);
}

export function formatPercent(value: number | null) {
  if (value === null) {
    return NOT_RECORDED;
  }
  return `${percentFormat.format(value)}%`;
}

export function formatOptionalDate(value: string | null) {
  return value ? formatCoverageDate(value) : NOT_RECORDED;
}

export function policyQueueStatus(policy: VobQueuePolicy): VobQueueStatus {
  return policy.vobCase?.queueStatus ?? "not_started";
}

/**
 * Remainder is null when either stored amount was not verified.
 * A missing amount is not zero.
 */
export function benefitRemainder(total: number | null, met: number | null) {
  if (total === null || met === null) {
    return null;
  }
  return total - met;
}

export function checklistCompleteness(items: { status: ChecklistState }[]) {
  if (items.length === 0) {
    return null;
  }
  const complete = items.filter((item) => item.status === "complete").length;
  return Math.round((complete / items.length) * 100);
}

export function mapQueuePatientRow(
  value: unknown,
  organizationId: string,
): VobQueuePatient | null {
  const row = asRecord(value);
  if (!row) {
    return null;
  }

  const id = requiredText(row.id);
  const rowOrganizationId = requiredText(row.organization_id);
  const patientCode = requiredText(row.patient_code);
  const displayName = requiredText(row.display_name);
  const program = requiredText(row.program);
  const createdAt = requiredTimestamp(row.created_at);
  const updatedAt = requiredTimestamp(row.updated_at);

  if (
    !id ||
    !rowOrganizationId ||
    rowOrganizationId !== organizationId ||
    !patientCode ||
    !displayName ||
    !program ||
    !createdAt ||
    !updatedAt
  ) {
    return null;
  }

  return {
    id,
    organizationId: rowOrganizationId,
    patientCode,
    displayName,
    program,
  };
}

export function mapQueueCoverageRow(value: unknown, organizationId: string) {
  const row = asRecord(value);
  const patientId = row ? requiredText(row.patient_id) : undefined;
  if (!row || !patientId) {
    return null;
  }
  return mapCoverageRow(row, organizationId, patientId);
}

export function mapLinkedCoverageRow(
  value: unknown,
  organizationId: string,
): VobLinkedCoverage | null {
  const row = asRecord(value);
  if (!row) {
    return null;
  }

  const supersededAt = row.superseded_at;
  if (supersededAt !== null && (typeof supersededAt !== "string" || Number.isNaN(Date.parse(supersededAt)))) {
    return null;
  }

  const rank = row.coverage_rank;
  if (typeof rank !== "number" || !Number.isInteger(rank) || rank < 1) {
    return null;
  }

  const currentRow = {
    ...row,
    superseded_at: null,
    coverage_rank: rank === 1 ? 1 : 2,
  };
  const coverage = mapQueueCoverageRow(currentRow, organizationId);
  if (!coverage) {
    return null;
  }

  return { ...coverage, coverageRank: rank, superseded: supersededAt !== null };
}

export function mapVobCaseRow(value: unknown, organizationId: string): VobCaseRecord | null {
  const row = asRecord(value);
  if (!row) {
    return null;
  }

  const id = requiredText(row.id);
  const rowOrganizationId = requiredText(row.organization_id);
  const vobCode = requiredText(row.vob_code);
  const patientId = requiredText(row.patient_id);
  const coverageId = requiredText(row.coverage_id);
  const queueStatus = oneOf(VOB_QUEUE_STATUSES, row.queue_status);
  const currentStage = stageId(row.current_stage);
  const priority = oneOf(VOB_PRIORITIES, row.priority);
  const ownerMemberId = optionalMemberId(row.owner_member_id);
  const dueOn = optionalCalendarDate(row.due_on);
  const reviewOutcome =
    row.review_outcome === null ? null : oneOf(REVIEW_OUTCOMES, row.review_outcome);
  const eligibilityStatus = oneOf(ELIGIBILITY_STATUSES, row.eligibility_status);
  const eligibilityEffectiveOn = optionalCalendarDate(row.eligibility_effective_on);
  const eligibilityTerminationOn = optionalCalendarDate(row.eligibility_termination_on);
  const coverageStatusText = optionalText(row.coverage_status_text);
  const verificationSource = optionalText(row.verification_source);
  const eligibilityReferenceNumber = optionalText(row.eligibility_reference_number);
  const networkStatus =
    row.network_status === null ? null : oneOf(NETWORK_STATUSES, row.network_status);
  const behavioralHealthCoverage = optionalText(row.behavioral_health_coverage);
  const copayAmount = optionalNumber(row.copay_amount, 0);
  const coinsurancePercent = optionalNumber(row.coinsurance_percent, 0, 100);
  const deductibleAmount = optionalNumber(row.deductible_amount, 0);
  const deductibleMetAmount = optionalNumber(row.deductible_met_amount, 0);
  const oopMaximumAmount = optionalNumber(row.oop_maximum_amount, 0);
  const oopMetAmount = optionalNumber(row.oop_met_amount, 0);
  const serviceName = optionalText(row.service_name);
  const serviceCoverage =
    row.service_coverage === null ? null : oneOf(SERVICE_COVERAGES, row.service_coverage);
  const referralRequired = oneOf(REQUIREMENT_ANSWERS, row.referral_required);
  const paRequirement = oneOf(REQUIREMENT_ANSWERS, row.pa_requirement);
  const requirementService = optionalText(row.requirement_service);
  const requirementSource = optionalText(row.requirement_source);
  const requirementReferenceNumber = optionalText(row.requirement_reference_number);
  const requirementVerifiedOn = optionalCalendarDate(row.requirement_verified_on);
  const openedAt = requiredTimestamp(row.opened_at);
  const completedAt = optionalTimestamp(row.completed_at);
  const updatedAt = requiredTimestamp(row.updated_at);

  if (
    !id ||
    !rowOrganizationId ||
    rowOrganizationId !== organizationId ||
    !vobCode ||
    canonicalVobCode(vobCode) !== vobCode ||
    !patientId ||
    !coverageId ||
    !queueStatus ||
    !currentStage ||
    !priority ||
    ownerMemberId === undefined ||
    dueOn === undefined ||
    reviewOutcome === undefined ||
    !eligibilityStatus ||
    eligibilityEffectiveOn === undefined ||
    eligibilityTerminationOn === undefined ||
    coverageStatusText === undefined ||
    verificationSource === undefined ||
    eligibilityReferenceNumber === undefined ||
    networkStatus === undefined ||
    behavioralHealthCoverage === undefined ||
    copayAmount === undefined ||
    coinsurancePercent === undefined ||
    deductibleAmount === undefined ||
    deductibleMetAmount === undefined ||
    oopMaximumAmount === undefined ||
    oopMetAmount === undefined ||
    serviceName === undefined ||
    serviceCoverage === undefined ||
    !referralRequired ||
    !paRequirement ||
    requirementService === undefined ||
    requirementSource === undefined ||
    requirementReferenceNumber === undefined ||
    requirementVerifiedOn === undefined ||
    !openedAt ||
    completedAt === undefined ||
    !updatedAt
  ) {
    return null;
  }

  if (
    deductibleAmount !== null &&
    deductibleMetAmount !== null &&
    deductibleMetAmount > deductibleAmount
  ) {
    return null;
  }
  if (oopMaximumAmount !== null && oopMetAmount !== null && oopMetAmount > oopMaximumAmount) {
    return null;
  }

  return {
    id,
    organizationId: rowOrganizationId,
    vobCode,
    patientId,
    coverageId,
    queueStatus,
    currentStage,
    priority,
    ownerMemberId,
    dueOn,
    reviewOutcome,
    eligibilityStatus,
    eligibilityEffectiveOn,
    eligibilityTerminationOn,
    coverageStatusText,
    verificationSource,
    eligibilityReferenceNumber,
    networkStatus,
    behavioralHealthCoverage,
    copayAmount,
    coinsurancePercent,
    deductibleAmount,
    deductibleMetAmount,
    oopMaximumAmount,
    oopMetAmount,
    serviceName,
    serviceCoverage,
    referralRequired,
    paRequirement,
    requirementService,
    requirementSource,
    requirementReferenceNumber,
    requirementVerifiedOn,
    openedAt,
    completedAt,
    updatedAt,
  };
}

export function mapChecklistRow(
  value: unknown,
  organizationId: string,
  vobCaseId: string,
): VobChecklistRecord | null {
  const row = asRecord(value);
  if (!row) {
    return null;
  }

  const id = requiredText(row.id);
  const rowOrganizationId = requiredText(row.organization_id);
  const rowCaseId = requiredText(row.vob_case_id);
  const itemCode = requiredText(row.item_code);
  const label = requiredText(row.label);
  const status = oneOf(CHECKLIST_STATES, row.status);
  const sortOrder = row.sort_order;

  if (
    !id ||
    !rowOrganizationId ||
    rowOrganizationId !== organizationId ||
    !rowCaseId ||
    rowCaseId !== vobCaseId ||
    !itemCode ||
    !label ||
    !status ||
    typeof sortOrder !== "number" ||
    !Number.isInteger(sortOrder)
  ) {
    return null;
  }

  return {
    id,
    organizationId: rowOrganizationId,
    vobCaseId: rowCaseId,
    itemCode,
    label,
    status,
    sortOrder,
  };
}

export function mapEvidenceRow(
  value: unknown,
  organizationId: string,
  vobCaseId: string,
): Omit<VobEvidenceRecord, "verifiedByName"> | null {
  const row = asRecord(value);
  if (!row) {
    return null;
  }

  const id = requiredText(row.id);
  const rowOrganizationId = requiredText(row.organization_id);
  const rowCaseId = requiredText(row.vob_case_id);
  const method = oneOf(VERIFICATION_METHODS, row.method);
  const verifiedByMemberId = requiredText(row.verified_by_member_id);
  const verifiedAt = requiredTimestamp(row.verified_at);
  const payerRepresentative = optionalText(row.payer_representative);
  const referenceNumber = optionalText(row.reference_number);
  const createdAt = requiredTimestamp(row.created_at);

  if (
    !id ||
    !rowOrganizationId ||
    rowOrganizationId !== organizationId ||
    !rowCaseId ||
    rowCaseId !== vobCaseId ||
    !method ||
    !verifiedByMemberId ||
    !verifiedAt ||
    payerRepresentative === undefined ||
    referenceNumber === undefined ||
    !createdAt
  ) {
    return null;
  }

  return {
    id,
    organizationId: rowOrganizationId,
    vobCaseId: rowCaseId,
    method,
    verifiedByMemberId,
    verifiedAt,
    payerRepresentative,
    referenceNumber,
  };
}

export function mapBenefitBalanceRow(
  value: unknown,
  organizationId: string,
  vobCaseId: string,
): VobBenefitRemainder | null {
  const row = asRecord(value);
  if (!row) {
    return null;
  }

  const rowOrganizationId = requiredText(row.organization_id);
  const rowCaseId = requiredText(row.vob_case_id);
  const deductibleRemaining = optionalNumber(row.deductible_remaining_amount, 0);
  const oopRemaining = optionalNumber(row.oop_remaining_amount, 0);

  if (
    !rowOrganizationId ||
    rowOrganizationId !== organizationId ||
    !rowCaseId ||
    rowCaseId !== vobCaseId ||
    deductibleRemaining === undefined ||
    oopRemaining === undefined
  ) {
    return null;
  }

  return { deductibleRemaining, oopRemaining };
}

export function mapMemberName(value: unknown, organizationId: string) {
  const row = asRecord(value);
  if (!row) {
    return null;
  }

  const id = requiredText(row.id);
  const rowOrganizationId = requiredText(row.organization_id);
  const profile = embeddedRecord(row.profiles);
  const displayName = profile ? requiredText(profile.display_name) : undefined;

  if (!id || !rowOrganizationId || rowOrganizationId !== organizationId || !displayName) {
    return null;
  }

  return { id, displayName };
}

function mapAll<T>(rows: unknown, mapRow: (value: unknown) => T | null) {
  if (!Array.isArray(rows)) {
    return null;
  }
  const mapped: T[] = [];
  for (const row of rows) {
    const item = mapRow(row);
    if (!item) {
      return null;
    }
    mapped.push(item);
  }
  return mapped;
}

function nameMap(members: { id: string; displayName: string }[]) {
  const names = new Map<string, string>();
  for (const member of members) {
    if (names.has(member.id)) {
      return null;
    }
    names.set(member.id, member.displayName);
  }
  return names;
}

function compareCases(left: VobCaseRecord, right: VobCaseRecord) {
  const opened = Date.parse(left.openedAt) - Date.parse(right.openedAt);
  if (opened !== 0) {
    return opened;
  }
  return left.vobCode.localeCompare(right.vobCode);
}

function latestCaseByCoverage(cases: VobCaseRecord[]) {
  const latest = new Map<string, VobCaseRecord>();
  for (const vobCase of cases) {
    const current = latest.get(vobCase.coverageId);
    if (!current || compareCases(vobCase, current) > 0) {
      latest.set(vobCase.coverageId, vobCase);
    }
  }
  return latest;
}

export function assembleVobQueue(input: {
  organizationId: string;
  patients: VobQueuePatient[];
  coverages: PatientCoverage[];
  cases: VobCaseRecord[];
  ownerNames: ReadonlyMap<string, string>;
}): { policies: VobQueuePolicy[]; uncovered: VobQueuePatient[] } | null {
  const patients = new Map<string, VobQueuePatient>();
  for (const patient of input.patients) {
    if (patient.organizationId !== input.organizationId || patients.has(patient.id)) {
      return null;
    }
    patients.set(patient.id, patient);
  }

  const coveredPatientIds = new Set<string>();
  const coverageIds = new Set<string>();
  const policies: VobQueuePolicy[] = [];

  for (const coverage of input.coverages) {
    if (
      coverage.organizationId !== input.organizationId ||
      coverageIds.has(coverage.id) ||
      (coverage.coverageRank !== 1 && coverage.coverageRank !== 2)
    ) {
      return null;
    }
    const patient = patients.get(coverage.patientId);
    if (!patient) {
      return null;
    }
    coverageIds.add(coverage.id);
    coveredPatientIds.add(patient.id);
    policies.push({ patient, coverage, vobCase: null });
  }

  const latest = latestCaseByCoverage(input.cases);
  for (const vobCase of latest.values()) {
    if (vobCase.organizationId !== input.organizationId) {
      return null;
    }
    if (!coverageIds.has(vobCase.coverageId)) {
      continue;
    }
    const policy = policies.find((item) => item.coverage.id === vobCase.coverageId);
    if (!policy || policy.patient.id !== vobCase.patientId) {
      return null;
    }
    policy.vobCase = {
      ...vobCase,
      ownerName: vobCase.ownerMemberId
        ? (input.ownerNames.get(vobCase.ownerMemberId) ?? null)
        : null,
    };
  }

  policies.sort((left, right) => {
    const code = left.patient.patientCode.localeCompare(right.patient.patientCode);
    if (code !== 0) {
      return code;
    }
    return left.coverage.coverageRank - right.coverage.coverageRank;
  });

  const uncovered = input.patients
    .filter((patient) => !coveredPatientIds.has(patient.id))
    .sort((left, right) => left.patientCode.localeCompare(right.patientCode));

  return { policies, uncovered };
}

function includesQuery(fields: string[], query: string) {
  if (query.length === 0) {
    return true;
  }
  const needle = query.toLowerCase();
  return fields.some((field) => field.toLowerCase().includes(needle));
}

export function filterVobPolicies(policies: VobQueuePolicy[], filters: VobQueueFilters) {
  return policies.filter((policy) => {
    if (filters.status && policyQueueStatus(policy) !== filters.status) {
      return false;
    }
    if (filters.priority) {
      if (!policy.vobCase || policy.vobCase.priority !== filters.priority) {
        return false;
      }
    }
    return includesQuery(
      [
        policy.patient.displayName,
        policy.patient.patientCode,
        policy.patient.program,
        policy.coverage.payerName,
        policy.vobCase?.vobCode ?? "",
      ],
      filters.query,
    );
  });
}

export function filterUncoveredPatients(patients: VobQueuePatient[], query: string) {
  return patients.filter((patient) =>
    includesQuery([patient.displayName, patient.patientCode, patient.program], query),
  );
}

export function summarizeVobQueue(
  policies: VobQueuePolicy[],
  uncovered: VobQueuePatient[],
): VobQueueSummary {
  const countStatus = (status: VobQueueStatus) =>
    policies.filter((policy) => policyQueueStatus(policy) === status).length;

  return {
    policyCount: policies.length,
    patientsWithCoverage: new Set(policies.map((policy) => policy.patient.id)).size,
    patientsWithoutCoverage: uncovered.length,
    notStarted: countStatus("not_started"),
    inProgress: countStatus("in_progress"),
    needsReview: countStatus("needs_review"),
    verified: countStatus("verified"),
    unableToVerify: countStatus("unable_to_verify"),
    paRequired: policies.filter((policy) => policy.vobCase?.paRequirement === "yes").length,
  };
}

export function vobSummaryCards(summary: VobQueueSummary): VobSummaryCard[] {
  return [
    {
      id: "policies",
      label: "Current policies",
      value: String(summary.policyCount),
      supportingText: `${summary.patientsWithCoverage} unique patients with current insurance`,
      tone: "neutral",
    },
    {
      id: "patients-without-coverage",
      label: "No current insurance",
      value: String(summary.patientsWithoutCoverage),
      supportingText: "Unique patients. Not included in the policy count.",
      tone: summary.patientsWithoutCoverage > 0 ? "warning" : "neutral",
    },
    {
      id: "not-started",
      label: "Not Started",
      value: String(summary.notStarted),
      supportingText: "Policies with no case, or a case still not started",
      tone: "neutral",
    },
    {
      id: "in-progress",
      label: "In Progress",
      value: String(summary.inProgress),
      supportingText: "Current policies",
      tone: "attention",
    },
    {
      id: "needs-review",
      label: "Needs Review",
      value: String(summary.needsReview),
      supportingText: "Current policies",
      tone: "warning",
    },
    {
      id: "verified",
      label: "Verified",
      value: String(summary.verified),
      supportingText: "Current policies",
      tone: "positive",
    },
    {
      id: "unable-to-verify",
      label: "Unable to Verify",
      value: String(summary.unableToVerify),
      supportingText: "VOB case status. Separate from insurance eligibility.",
      tone: "negative",
    },
    {
      id: "pa-required",
      label: "PA Required",
      value: String(summary.paRequired),
      supportingText: "Cases recorded as yes. Not prior authorization approval.",
      tone: "attention",
    },
  ];
}

export function interpretVobQueueRows(input: {
  organizationId: string;
  patients: unknown;
  patientsError: unknown;
  coverages: unknown;
  coveragesError: unknown;
  cases: unknown;
  casesError: unknown;
  members: unknown;
  membersError: unknown;
  truncated: boolean;
}): { status: "ok"; policies: VobQueuePolicy[]; uncovered: VobQueuePatient[]; truncated: boolean } | {
  status: "error";
} {
  if (
    input.patientsError ||
    input.coveragesError ||
    input.casesError ||
    input.membersError ||
    !Array.isArray(input.patients) ||
    !Array.isArray(input.coverages) ||
    !Array.isArray(input.cases) ||
    !Array.isArray(input.members)
  ) {
    return { status: "error" };
  }

  const patients = mapAll(input.patients, (row) =>
    mapQueuePatientRow(row, input.organizationId),
  );
  const coverages = mapAll(input.coverages, (row) =>
    mapQueueCoverageRow(row, input.organizationId),
  );
  const cases = mapAll(input.cases, (row) => mapVobCaseRow(row, input.organizationId));
  const members = mapAll(input.members, (row) => mapMemberName(row, input.organizationId));

  if (!patients || !coverages || !cases || !members) {
    return { status: "error" };
  }

  const ownerNames = nameMap(members);
  if (!ownerNames) {
    return { status: "error" };
  }

  const assembled = assembleVobQueue({
    organizationId: input.organizationId,
    patients,
    coverages,
    cases,
    ownerNames,
  });
  if (!assembled) {
    return { status: "error" };
  }

  return { status: "ok", ...assembled, truncated: input.truncated };
}

export function interpretVobWorkspace(input: {
  organizationId: string;
  vobCode: string;
  caseRow: unknown;
  caseError: unknown;
  patientRow: unknown;
  patientError: unknown;
  coverageRow: unknown;
  coverageError: unknown;
  checklistRows: unknown;
  checklistError: unknown;
  evidenceRows: unknown;
  evidenceError: unknown;
  balanceRow: unknown;
  balanceError: unknown;
  memberRows: unknown;
  memberError: unknown;
}): { status: "ok"; workspace: VobWorkspace } | { status: "error" } | { status: "not-found" } {
  if (input.caseError) {
    return { status: "error" };
  }
  if (input.caseRow === null) {
    return { status: "not-found" };
  }

  const vobCase = mapVobCaseRow(input.caseRow, input.organizationId);
  if (!vobCase || vobCase.vobCode !== input.vobCode) {
    return { status: "error" };
  }

  if (
    input.patientError ||
    input.coverageError ||
    input.checklistError ||
    input.evidenceError ||
    input.balanceError ||
    input.memberError
  ) {
    return { status: "error" };
  }

  const patient = mapQueuePatientRow(input.patientRow, input.organizationId);
  const coverage = mapLinkedCoverageRow(input.coverageRow, input.organizationId);
  const checklist = mapAll(input.checklistRows, (row) =>
    mapChecklistRow(row, input.organizationId, vobCase.id),
  );
  const evidence = mapAll(input.evidenceRows, (row) =>
    mapEvidenceRow(row, input.organizationId, vobCase.id),
  );
  const members = mapAll(input.memberRows, (row) => mapMemberName(row, input.organizationId));

  if (!patient || !coverage || !checklist || !evidence || !members) {
    return { status: "error" };
  }
  if (patient.id !== vobCase.patientId || coverage.id !== vobCase.coverageId) {
    return { status: "error" };
  }
  if (coverage.patientId !== vobCase.patientId) {
    return { status: "error" };
  }

  let balances: VobBenefitRemainder;
  if (input.balanceRow === null) {
    balances = {
      deductibleRemaining: benefitRemainder(
        vobCase.deductibleAmount,
        vobCase.deductibleMetAmount,
      ),
      oopRemaining: benefitRemainder(vobCase.oopMaximumAmount, vobCase.oopMetAmount),
    };
  } else {
    const mapped = mapBenefitBalanceRow(input.balanceRow, input.organizationId, vobCase.id);
    if (!mapped) {
      return { status: "error" };
    }
    balances = mapped;
  }

  const ownerNames = nameMap(members);
  if (!ownerNames) {
    return { status: "error" };
  }

  checklist.sort((left, right) => {
    const order = left.sortOrder - right.sortOrder;
    if (order !== 0) {
      return order;
    }
    return left.itemCode.localeCompare(right.itemCode);
  });

  const namedEvidence: VobEvidenceRecord[] = evidence
    .map((item) => ({
      ...item,
      verifiedByName: ownerNames.get(item.verifiedByMemberId) ?? null,
    }))
    .sort((left, right) => {
      const verified = Date.parse(right.verifiedAt) - Date.parse(left.verifiedAt);
      if (verified !== 0) {
        return verified;
      }
      return right.id.localeCompare(left.id);
    });

  return {
    status: "ok",
    workspace: {
      patient,
      coverage,
      vobCase: {
        ...vobCase,
        ownerName: vobCase.ownerMemberId
          ? (ownerNames.get(vobCase.ownerMemberId) ?? null)
          : null,
      },
      checklist,
      evidence: namedEvidence,
      deductibleRemaining: balances.deductibleRemaining,
      oopRemaining: balances.oopRemaining,
    },
  };
}
