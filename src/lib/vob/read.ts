import { mapEligibilityExceptionRows, type EligibilityExceptionItem } from "@/lib/vob/automation/exceptions";
import { isCalendarDate } from "@/lib/patients/coverage";
import { READ_ATTEMPT_LIMIT } from "@/lib/prior-authorization/model";
import { getOperatorContext } from "@/lib/auth/membership";
import { CURRENT_COVERAGE_COLUMNS } from "@/lib/patients/coverage";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  VOB_BALANCE_COLUMNS,
  VOB_CASE_COLUMNS,
  VOB_CHECKLIST_COLUMNS,
  VOB_EVIDENCE_COLUMNS,
  VOB_LIST_LIMIT,
  VOB_PATIENT_COLUMNS,
  canonicalVobCode,
  interpretVobQueueRows,
  interpretVobWorkspace,
  mapVobCaseRow,
  type VobQueueListResult,
  type VobWorkspaceResult,
} from "@/lib/vob/model";

/**
 * Server-only Verification of Benefits reads for the signed-in organization.
 * Uses the cookie session and publishable key. No service-role client and no writes.
 * Selects omit insurance member_id, group_number, and evidence source_notes.
 */

const MEMBER_COLUMNS = "id, organization_id, profiles ( display_name )";

type Access =
  | { status: "ok"; organizationId: string }
  | { status: "restricted" }
  | { status: "error" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

function textIds(rows: unknown, key: string) {
  if (!Array.isArray(rows)) {
    return [];
  }
  const ids = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      continue;
    }
    const value = (row as Record<string, unknown>)[key];
    if (typeof value === "string" && value.length > 0) {
      ids.add(value);
    }
  }
  return [...ids];
}

async function resolveVobAccess(): Promise<Access> {
  const lookup = await getOperatorContext();
  if (lookup.status !== "ok") {
    return { status: lookup.status };
  }
  if (lookup.operator.role === "scheduler") {
    return { status: "restricted" };
  }
  return { status: "ok", organizationId: lookup.operator.organizationId };
}

async function openVobClient() {
  try {
    return await createServerSupabaseClient();
  } catch {
    return null;
  }
}

export type EligibilityExceptionList =
  | { status: "ok"; items: EligibilityExceptionItem[] }
  | { status: "error"; attempts: number; transient: boolean }
  | { status: "restricted" }
  | { status: "unauthenticated" };

export type VobExceptionSubject = {
  id: string;
  organizationId: string;
  vobCode: string;
  dueOn: string | null;
};

export type VobExceptionSubjectList =
  | { status: "ok"; subjects: VobExceptionSubject[]; truncated: boolean }
  | { status: "error"; attempts: number; transient: boolean }
  | { status: "restricted" }
  | { status: "unauthenticated" };

export async function listEligibilityExceptions(): Promise<EligibilityExceptionList> {
  const access = await resolveVobAccess();
  if (access.status === "unauthenticated") {
    return { status: "unauthenticated" };
  }
  if (access.status !== "ok") {
    return { status: "restricted" };
  }

  const supabase = await openVobClient();
  if (!supabase) {
    return { status: "error", attempts: 0, transient: false };
  }

  const exceptions = await readRows(() =>
    supabase
      .from("eligibility_automation_exceptions")
      .select("vob_case_id, outcome, reason, received_at")
      .eq("organization_id", access.organizationId)
      .order("received_at", { ascending: true })
      .limit(100),
  );
  if (exceptions.error || !Array.isArray(exceptions.data)) {
    return { status: "error", attempts: exceptions.attempts, transient: exceptions.transient };
  }

  const caseIds = exceptions.data
    .map((row) => {
      if (!row || typeof row !== "object") {
        return null;
      }
      const id = (row as { vob_case_id?: unknown }).vob_case_id;
      return typeof id === "string" ? id : null;
    })
    .filter((id): id is string => id !== null);
  const codes =
    caseIds.length === 0
      ? { data: [] as unknown[], error: null }
      : await supabase
          .from("vob_cases")
          .select("id, vob_code")
          .eq("organization_id", access.organizationId)
          .in("id", caseIds);
  if (codes.error || !Array.isArray(codes.data)) {
    return { status: "error", attempts: 1, transient: Boolean(codes.error) };
  }

  const caseCodes = new Map<string, string>();
  for (const row of codes.data) {
    if (!row || typeof row !== "object") {
      return { status: "error", attempts: 1, transient: false };
    }
    const record = row as { id?: unknown; vob_code?: unknown };
    if (typeof record.id === "string" && typeof record.vob_code === "string") {
      caseCodes.set(record.id, record.vob_code);
    }
  }
  const items = mapEligibilityExceptionRows(exceptions.data, caseCodes);
  if (!items) {
    return { status: "error", attempts: exceptions.attempts, transient: false };
  }
  return { status: "ok", items };
}

export async function listVobExceptionSubjects(): Promise<VobExceptionSubjectList> {
  const access = await resolveVobAccess();
  if (access.status === "unauthenticated") {
    return { status: "unauthenticated" };
  }
  if (access.status !== "ok") {
    return { status: "restricted" };
  }
  const supabase = await openVobClient();
  if (!supabase) {
    return { status: "error", attempts: 0, transient: false };
  }
  const cases = await readRows(() =>
    supabase
      .from("vob_cases")
      .select("id, organization_id, vob_code, due_on", { count: "exact" })
      .eq("organization_id", access.organizationId)
      .order("vob_code", { ascending: true })
      .limit(1000),
  );
  const count = cases.count ?? null;
  if (cases.error || !Array.isArray(cases.data) || count === null) {
    return { status: "error", attempts: cases.attempts, transient: cases.transient };
  }
  const subjects: VobExceptionSubject[] = [];
  for (const row of cases.data) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      return { status: "error", attempts: cases.attempts, transient: false };
    }
    const record = row as Record<string, unknown>;
    if (record.organization_id !== access.organizationId) {
      return { status: "error", attempts: cases.attempts, transient: false };
    }
    if (typeof record.id !== "string" || typeof record.vob_code !== "string") {
      return { status: "error", attempts: cases.attempts, transient: false };
    }
    const dueOn = record.due_on;
    if (dueOn !== null && (typeof dueOn !== "string" || !isCalendarDate(dueOn))) {
      return { status: "error", attempts: cases.attempts, transient: false };
    }
    subjects.push({
      id: record.id,
      organizationId: access.organizationId,
      vobCode: record.vob_code,
      dueOn,
    });
  }
  return { status: "ok", subjects, truncated: count > cases.data.length };
}

async function readRows(
  query: () => PromiseLike<{ data: unknown; error: { message?: string } | null; count?: number | null }>,
) {
  let attempts = 0;
  let last: { data: unknown; error: { message?: string } | null; count?: number | null } = {
    data: null,
    error: { message: "not run" },
    count: null,
  };
  while (attempts < READ_ATTEMPT_LIMIT) {
    attempts += 1;
    last = await query();
    if (!last.error) {
      return { ...last, attempts, transient: false };
    }
  }
  return { ...last, attempts, transient: true };
}

export async function listOrganizationVobQueue(): Promise<VobQueueListResult> {
  const access = await resolveVobAccess();
  if (access.status !== "ok") {
    return { status: access.status };
  }

  const supabase = await openVobClient();
  if (!supabase) {
    return { status: "error" };
  }

  const organizationId = access.organizationId;
  const [patients, coverages, cases] = await Promise.all([
    supabase
      .from("patients")
      .select(VOB_PATIENT_COLUMNS, { count: "exact" })
      .eq("organization_id", organizationId)
      .order("patient_code", { ascending: true })
      .limit(VOB_LIST_LIMIT),
    supabase
      .from("insurance_coverages")
      .select(CURRENT_COVERAGE_COLUMNS, { count: "exact" })
      .eq("organization_id", organizationId)
      .is("superseded_at", null)
      .in("coverage_rank", [1, 2])
      .order("patient_id", { ascending: true })
      .order("coverage_rank", { ascending: true })
      .limit(VOB_LIST_LIMIT),
    supabase
      .from("vob_cases")
      .select(VOB_CASE_COLUMNS, { count: "exact" })
      .eq("organization_id", organizationId)
      .order("opened_at", { ascending: false })
      .limit(VOB_LIST_LIMIT),
  ]);

  const ownerIds = textIds(cases.data, "owner_member_id");
  const members =
    ownerIds.length === 0
      ? { data: [] as unknown[], error: null }
      : await supabase
          .from("organization_members")
          .select(MEMBER_COLUMNS)
          .eq("organization_id", organizationId)
          .in("id", ownerIds);

  const listed = [patients, coverages, cases];
  if (listed.some((result) => !result.error && result.count === null)) {
    return { status: "error" };
  }

  const truncated = listed.some(
    (result) =>
      typeof result.count === "number" &&
      Array.isArray(result.data) &&
      result.count > result.data.length,
  );

  return interpretVobQueueRows({
    organizationId,
    patients: patients.data,
    patientsError: patients.error,
    coverages: coverages.data,
    coveragesError: coverages.error,
    cases: cases.data,
    casesError: cases.error,
    members: members.data,
    membersError: members.error,
    truncated,
  });
}

export async function getOrganizationVobWorkspace(
  rawCode: string,
): Promise<VobWorkspaceResult> {
  const vobCode = canonicalVobCode(rawCode);
  if (!vobCode) {
    return { status: "not-found" };
  }

  const access = await resolveVobAccess();
  if (access.status !== "ok") {
    return { status: access.status };
  }

  const supabase = await openVobClient();
  if (!supabase) {
    return { status: "error" };
  }

  const organizationId = access.organizationId;
  const caseResult = await supabase
    .from("vob_cases")
    .select(VOB_CASE_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("vob_code", vobCode)
    .maybeSingle();

  if (caseResult.error) {
    return { status: "error" };
  }
  if (!caseResult.data) {
    return { status: "not-found" };
  }

  const vobCase = mapVobCaseRow(caseResult.data, organizationId);
  if (!vobCase) {
    return { status: "error" };
  }

  const [patientResult, coverageResult, checklistResult, evidenceResult, balanceResult] =
    await Promise.all([
      supabase
        .from("patients")
        .select(VOB_PATIENT_COLUMNS)
        .eq("organization_id", organizationId)
        .eq("id", vobCase.patientId)
        .maybeSingle(),
      supabase
        .from("insurance_coverages")
        .select(CURRENT_COVERAGE_COLUMNS)
        .eq("organization_id", organizationId)
        .eq("id", vobCase.coverageId)
        .maybeSingle(),
      supabase
        .from("vob_checklist_items")
        .select(VOB_CHECKLIST_COLUMNS, { count: "exact" })
        .eq("organization_id", organizationId)
        .eq("vob_case_id", vobCase.id)
        .limit(VOB_LIST_LIMIT),
      supabase
        .from("vob_verification_evidence")
        .select(VOB_EVIDENCE_COLUMNS, { count: "exact" })
        .eq("organization_id", organizationId)
        .eq("vob_case_id", vobCase.id)
        .limit(VOB_LIST_LIMIT),
      supabase
        .from("vob_benefit_balances")
        .select(VOB_BALANCE_COLUMNS)
        .eq("organization_id", organizationId)
        .eq("vob_case_id", vobCase.id)
        .maybeSingle(),
    ]);

  const childLists = [checklistResult, evidenceResult];
  if (
    childLists.some(
      (result) =>
        (!result.error && result.count === null) ||
        (typeof result.count === "number" &&
          Array.isArray(result.data) &&
          result.count > result.data.length),
    )
  ) {
    return { status: "error" };
  }

  const memberIds = [
    ...new Set([
      ...textIds([caseResult.data], "owner_member_id"),
      ...textIds(evidenceResult.data, "verified_by_member_id"),
    ]),
  ];
  const members =
    memberIds.length === 0
      ? { data: [] as unknown[], error: null }
      : await supabase
          .from("organization_members")
          .select(MEMBER_COLUMNS)
          .eq("organization_id", organizationId)
          .in("id", memberIds);

  return interpretVobWorkspace({
    organizationId,
    vobCode,
    caseRow: caseResult.data,
    caseError: caseResult.error,
    patientRow: patientResult.data,
    patientError: patientResult.error,
    coverageRow: coverageResult.data,
    coverageError: coverageResult.error,
    checklistRows: checklistResult.data,
    checklistError: checklistResult.error,
    evidenceRows: evidenceResult.data,
    evidenceError: evidenceResult.error,
    balanceRow: balanceResult.data,
    balanceError: balanceResult.error,
    memberRows: members.data,
    memberError: members.error,
  });
}
