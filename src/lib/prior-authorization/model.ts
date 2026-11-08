import { NOT_RECORDED, formatCoverageDate, isCalendarDate } from "@/lib/patients/coverage";
import type { PacketEligibility } from "@/lib/prior-authorization/packet/types";

export const PA_LIST_LIMIT = 1000;

export const PA_CASE_COLUMNS =
  "id, organization_id, case_code, patient_id, coverage_id, payer_name, service_name, procedure_code, service_on, queue_status, current_stage, pa_requirement, due_on, submitted, submitted_at, priority, updated_at";

export const PA_COVERAGE_FACT_COLUMNS =
  "id, organization_id, payer_name, plan_type, eligibility_status";

const PROCEDURE_CODE = /^[A-Z0-9]{4,5}$/;

export const UNAVAILABLE_ELIGIBILITY = { state: "unavailable" } as const satisfies PacketEligibility;

export const PA_PATIENT_COLUMNS =
  "id, organization_id, patient_code, display_name, program";

export const PA_DECISION_COLUMNS =
  "id, organization_id, prior_authorization_case_id, kind, decision_on, effective_on, expiration_on, approved_units, denial_reason_category";

const DENIAL_REASON_CODE = /^[a-z0-9_]{1,40}$/;

export const PA_UTILIZATION_COLUMNS =
  "id, organization_id, prior_authorization_case_id, used_units";

export const PA_DOCUMENT_FACT_COLUMNS =
  "id, organization_id, prior_authorization_case_id, item_code, status";

const PA_CODE = /^PA-[0-9]+$/;

export const PA_QUEUE_STATUSES = [
  "documentation_required",
  "ready_for_review",
  "ready_for_submission",
  "submitted",
  "payer_review",
  "additional_information_requested",
  "approved",
  "partial_approval",
  "denied",
  "expiring_soon",
  "expired",
  "reauthorization_needed",
] as const;

export const PA_REQUIREMENTS = ["yes", "no", "unknown"] as const;

export const PA_DECISION_KINDS = ["none", "approved", "partial_approval", "denied"] as const;

export const PA_STAGE_LABELS = {
  1: "Authorization requirement",
  2: "Documentation",
  3: "Review",
  4: "Submission",
  5: "Payer review",
  6: "Decision",
  7: "Utilization",
  8: "Reauthorization",
} as const;

export type PaQueueStatus = (typeof PA_QUEUE_STATUSES)[number];
export type PaRequirement = (typeof PA_REQUIREMENTS)[number];
export type PaDecisionKind = (typeof PA_DECISION_KINDS)[number];
export type PaStage = keyof typeof PA_STAGE_LABELS;

export type DenialReason =
  | { state: "absent" }
  | { state: "structured"; code: string }
  | { state: "withheld" };

export type PaDecisionRead = {
  kind: PaDecisionKind;
  decisionOn: string | null;
  effectiveOn: string | null;
  expirationOn: string | null;
  approvedUnits: number;
  denialReason: DenialReason;
};

export type PaDocumentIndicator = {
  reference: string;
  itemCode: string;
  status: "complete" | "missing" | "not_required";
};

export type FactRead = {
  attempts: number;
  unavailable: boolean;
  transient: boolean;
};

export const READ_ATTEMPT_LIMIT = 3;

export type PaQueueCase = {
  id: string;
  organizationId: string;
  caseCode: string;
  patientId: string;
  coverageId: string | null;
  payerName: string | null;
  planType: string | null;
  patientCode: string;
  patientName: string;
  program: string;
  serviceName: string;
  procedureCode: string | null;
  serviceOn: string | null;
  eligibility: PacketEligibility;
  documentRead: FactRead;
  eligibilityRead: FactRead;
  stage: PaStage;
  stageLabel: string;
  requirement: PaRequirement;
  queueStatus: PaQueueStatus;
  dueOn: string | null;
  submittedAt: string | null;
  decision: PaDecisionRead | null;
  usedUnits: number | null;
  documentItems: PaDocumentIndicator[] | null;
};

export type PaQueueReadResult =
  | { status: "ok"; cases: PaQueueCase[]; truncated: boolean }
  | { status: "restricted" }
  | { status: "error"; attempts?: number; transient?: boolean }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

export type PaCaseReadResult =
  | { status: "ok"; authorization: PaQueueCase }
  | { status: "not-found" }
  | { status: "restricted" }
  | { status: "error" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

export function canonicalPaCode(value: string) {
  const code = value.trim().toUpperCase();
  return PA_CODE.test(code) ? code : null;
}

export function interpretPaQueue(input: {
  organizationId: string;
  cases: unknown;
  patients: unknown;
  decisions: unknown;
  utilization: unknown;
  truncated: boolean;
}): { ok: true; cases: PaQueueCase[] } | { ok: false } {
  if (!Array.isArray(input.cases) || !Array.isArray(input.patients)) {
    return { ok: false };
  }
  if (!Array.isArray(input.decisions) || !Array.isArray(input.utilization)) {
    return { ok: false };
  }

  const patients = new Map<string, { code: string; name: string; program: string }>();
  for (const row of input.patients) {
    const patient = mapPatient(row, input.organizationId);
    if (!patient) {
      return { ok: false };
    }
    patients.set(patient.id, patient);
  }

  const decisions = new Map<string, PaDecisionRead>();
  for (const row of input.decisions) {
    const decision = mapDecision(row, input.organizationId);
    if (!decision) {
      return { ok: false };
    }
    if (decisions.has(decision.caseId)) {
      return { ok: false };
    }
    decisions.set(decision.caseId, decision.decision);
  }

  const usedUnits = new Map<string, number>();
  for (const row of input.utilization) {
    const usage = mapUtilization(row, input.organizationId);
    if (!usage) {
      return { ok: false };
    }
    if (usedUnits.has(usage.caseId)) {
      return { ok: false };
    }
    usedUnits.set(usage.caseId, usage.usedUnits);
  }

  const cases: PaQueueCase[] = [];
  for (const row of input.cases) {
    const authorization = mapCase(row, input.organizationId);
    if (!authorization) {
      return { ok: false };
    }
    const patient = patients.get(authorization.patientId);
    if (!patient) {
      return { ok: false };
    }
    cases.push({
      ...authorization,
      patientCode: patient.code,
      patientName: patient.name,
      program: patient.program,
      decision: decisions.get(authorization.id) ?? null,
      usedUnits: usedUnits.get(authorization.id) ?? null,
    });
  }

  cases.sort((left, right) => left.caseCode.localeCompare(right.caseCode));
  return { ok: true, cases };
}

export function filterPaQueue(cases: readonly PaQueueCase[], rawQuery?: string) {
  const query = rawQuery?.trim().toLocaleLowerCase() ?? "";
  if (!query) {
    return [...cases];
  }
  return cases.filter((authorization) =>
    [
      authorization.caseCode,
      authorization.patientName,
      authorization.patientCode,
      authorization.program,
      authorization.serviceName,
    ]
      .join(" ")
      .toLocaleLowerCase()
      .includes(query),
  );
}

export function requirementLabel(requirement: PaRequirement) {
  switch (requirement) {
    case "yes":
      return "Required";
    case "no":
      return "Not required";
    case "unknown":
      return "Unknown";
  }
}

export function queueStatusLabel(status: PaQueueStatus) {
  return status
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function decisionLabel(decision: PaDecisionRead | null) {
  if (!decision) {
    return NOT_RECORDED;
  }
  switch (decision.kind) {
    case "none":
      return "No decision recorded";
    case "approved":
      return "Approved";
    case "partial_approval":
      return "Partial approval";
    case "denied":
      return "Denied";
  }
}

/** A payer decision is approved, partial, or denied. kind none is only a stored placeholder. */
export function hasPayerDecision(decision: PaDecisionRead | null): decision is PaDecisionRead {
  return decision !== null && decision.kind !== "none";
}

export function approvedUnitsLabel(decision: PaDecisionRead | null) {
  if (!hasPayerDecision(decision)) {
    return NOT_RECORDED;
  }
  return String(decision.approvedUnits);
}

export function priorAuthorizationCounts(cases: readonly { decision: PaDecisionRead | null }[]) {
  return {
    total: cases.length,
    withoutCurrentDecision: cases.filter((item) => !hasPayerDecision(item.decision)).length,
    denials: cases.filter((item) => item.decision?.kind === "denied").length,
  };
}

export function unitsLabel(value: number | null) {
  return value === null ? NOT_RECORDED : String(value);
}

export function recordedDateLabel(value: string | null) {
  if (!value || !isCalendarDate(value)) {
    return NOT_RECORDED;
  }
  return formatCoverageDate(value);
}

function mapPatient(value: unknown, organizationId: string) {
  const row = record(value);
  if (!row || row.organization_id !== organizationId) {
    return null;
  }
  if (
    typeof row.id !== "string" ||
    typeof row.patient_code !== "string" ||
    typeof row.display_name !== "string" ||
    typeof row.program !== "string"
  ) {
    return null;
  }
  return {
    id: row.id,
    code: row.patient_code,
    name: row.display_name,
    program: row.program,
  };
}

function mapCase(value: unknown, organizationId: string) {
  const row = record(value);
  if (!row || row.organization_id !== organizationId) {
    return null;
  }
  if (
    typeof row.id !== "string" ||
    typeof row.case_code !== "string" ||
    !PA_CODE.test(row.case_code) ||
    typeof row.patient_id !== "string" ||
    typeof row.service_name !== "string" ||
    !isQueueStatus(row.queue_status) ||
    !isStage(row.current_stage) ||
    !isRequirement(row.pa_requirement)
  ) {
    return null;
  }
  const dueOn = optionalDate(row.due_on);
  const serviceOn = row.service_on === undefined ? null : optionalDate(row.service_on);
  const procedureCode = optionalProcedureCode(row.procedure_code);
  const submittedAt = optionalDate(datePrefix(row.submitted_at));
  if (dueOn === undefined || serviceOn === undefined || procedureCode === undefined || submittedAt === undefined) {
    return null;
  }
  return {
    id: row.id,
    organizationId,
    caseCode: row.case_code,
    patientId: row.patient_id,
    coverageId: typeof row.coverage_id === "string" ? row.coverage_id : null,
    payerName: textOrNull(row.payer_name),
    planType: null,
    serviceName: row.service_name,
    procedureCode,
    serviceOn,
    eligibility: UNAVAILABLE_ELIGIBILITY,
    documentRead: { attempts: 0, unavailable: false, transient: false },
    eligibilityRead: { attempts: 0, unavailable: true, transient: false },
    stage: row.current_stage,
    stageLabel: PA_STAGE_LABELS[row.current_stage],
    requirement: row.pa_requirement,
    queueStatus: row.queue_status,
    dueOn,
    submittedAt,
    documentItems: [],
  };
}

function mapDecision(value: unknown, organizationId: string) {
  const row = record(value);
  if (!row || row.organization_id !== organizationId) {
    return null;
  }
  if (
    typeof row.prior_authorization_case_id !== "string" ||
    !isDecisionKind(row.kind) ||
    typeof row.approved_units !== "number" ||
    !Number.isInteger(row.approved_units) ||
    row.approved_units < 0
  ) {
    return null;
  }
  if (row.kind === "denied" && row.approved_units !== 0) {
    return null;
  }
  const decisionOn = optionalDate(row.decision_on);
  const effectiveOn = optionalDate(row.effective_on);
  const expirationOn = optionalDate(row.expiration_on);
  if (decisionOn === undefined || effectiveOn === undefined || expirationOn === undefined) {
    return null;
  }
  return {
    caseId: row.prior_authorization_case_id,
    decision: {
      kind: row.kind,
      decisionOn,
      effectiveOn,
      expirationOn,
      approvedUnits: row.approved_units,
      denialReason: interpretDenialReason(row.denial_reason_category),
    },
  };
}

function interpretDenialReason(value: unknown): DenialReason {
  if (value === null || value === undefined || value === "") return { state: "absent" };
  if (typeof value !== "string") return { state: "withheld" };
  const code = value.trim();
  return DENIAL_REASON_CODE.test(code) ? { state: "structured", code } : { state: "withheld" };
}

function mapUtilization(value: unknown, organizationId: string) {
  const row = record(value);
  if (!row || row.organization_id !== organizationId) {
    return null;
  }
  if (
    typeof row.prior_authorization_case_id !== "string" ||
    typeof row.used_units !== "number" ||
    !Number.isInteger(row.used_units) ||
    row.used_units < 0
  ) {
    return null;
  }
  return {
    caseId: row.prior_authorization_case_id,
    usedUnits: row.used_units,
  };
}

function textOrNull(value: unknown) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function optionalProcedureCode(value: unknown) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string" || !PROCEDURE_CODE.test(value)) {
    return undefined;
  }
  return value;
}

function optionalDate(value: unknown) {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string" || !isCalendarDate(value)) {
    return undefined;
  }
  return value;
}

function datePrefix(value: unknown) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  return value.slice(0, 10);
}

function isQueueStatus(value: unknown): value is PaQueueStatus {
  return PA_QUEUE_STATUSES.some((status) => status === value);
}

function isRequirement(value: unknown): value is PaRequirement {
  return PA_REQUIREMENTS.some((requirement) => requirement === value);
}

function isDecisionKind(value: unknown): value is PaDecisionKind {
  return PA_DECISION_KINDS.some((kind) => kind === value);
}

function isStage(value: unknown): value is PaStage {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5 || value === 6 || value === 7 || value === 8;
}
