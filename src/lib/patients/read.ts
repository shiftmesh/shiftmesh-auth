import { getOperatorContext } from "@/lib/auth/membership";
import {
  buildPatientSearchFilter,
  canonicalPatientCode,
  normalizePatientSearch,
} from "@/lib/patients/search";
import type {
  OrganizationPatient,
  PatientListResult,
  PatientLookupResult,
} from "@/lib/patients/types";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Server-only reads of public.patients for the signed-in organization.
 * Uses the cookie session and publishable key. No service-role client and no writes.
 */

const PATIENT_COLUMNS =
  "id, organization_id, patient_code, display_name, program, created_at, updated_at";

/** PostgREST returns at most this many rows unless the project limit is lower. */
export const PATIENT_ROSTER_LIMIT = 1000;

type Access =
  | { status: "ok"; organizationId: string }
  | { status: "restricted" }
  | { status: "error" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

function mapPatientRow(
  value: unknown,
  organizationId: string,
): OrganizationPatient | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const row = value as Record<string, unknown>;
  const id = row.id;
  const rowOrganizationId = row.organization_id;
  const patientCode = row.patient_code;
  const displayName = row.display_name;
  const program = row.program;
  const createdAt = row.created_at;
  const updatedAt = row.updated_at;

  if (
    typeof id !== "string" ||
    typeof rowOrganizationId !== "string" ||
    rowOrganizationId !== organizationId ||
    typeof patientCode !== "string" ||
    typeof displayName !== "string" ||
    typeof program !== "string" ||
    typeof createdAt !== "string" ||
    typeof updatedAt !== "string"
  ) {
    return null;
  }

  return {
    id,
    organizationId: rowOrganizationId,
    patientCode,
    displayName,
    program,
    createdAt,
    updatedAt,
  };
}

async function resolvePatientAccess(): Promise<Access> {
  const lookup = await getOperatorContext();
  if (lookup.status !== "ok") {
    return { status: lookup.status };
  }

  if (lookup.operator.role === "scheduler") {
    return { status: "restricted" };
  }

  return { status: "ok", organizationId: lookup.operator.organizationId };
}

async function openPatientClient() {
  try {
    return await createServerSupabaseClient();
  } catch {
    return null;
  }
}

export async function listOrganizationPatients(
  rawQuery?: string,
): Promise<PatientListResult> {
  const access = await resolvePatientAccess();
  if (access.status !== "ok") {
    return { status: access.status };
  }

  const supabase = await openPatientClient();
  if (!supabase) {
    return { status: "error" };
  }

  const query = normalizePatientSearch(rawQuery);
  const organizationId = access.organizationId;

  const { count: total, error: totalError } = await supabase
    .from("patients")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId);

  if (totalError || total === null) {
    return { status: "error" };
  }

  let request = supabase
    .from("patients")
    .select(PATIENT_COLUMNS, { count: "exact" })
    .eq("organization_id", organizationId)
    .order("patient_code", { ascending: true })
    .limit(PATIENT_ROSTER_LIMIT);

  const filter = buildPatientSearchFilter(query);
  if (filter) {
    request = request.or(filter);
  }

  const { data, count: matchCount, error } = await request;
  if (error || matchCount === null || !Array.isArray(data)) {
    return { status: "error" };
  }

  const patients: OrganizationPatient[] = [];
  for (const row of data) {
    const patient = mapPatientRow(row, organizationId);
    if (!patient) {
      return { status: "error" };
    }
    patients.push(patient);
  }

  return {
    status: "ok",
    patients,
    total,
    matchCount,
    query,
    truncated: matchCount > patients.length,
  };
}

export async function getOrganizationPatientByCode(
  rawCode: string,
): Promise<PatientLookupResult> {
  const patientCode = canonicalPatientCode(rawCode);
  if (!patientCode) {
    return { status: "not-found" };
  }

  const access = await resolvePatientAccess();
  if (access.status !== "ok") {
    return { status: access.status };
  }

  const supabase = await openPatientClient();
  if (!supabase) {
    return { status: "error" };
  }

  const { data, error } = await supabase
    .from("patients")
    .select(PATIENT_COLUMNS)
    .eq("organization_id", access.organizationId)
    .eq("patient_code", patientCode)
    .maybeSingle();

  if (error) {
    return { status: "error" };
  }

  if (!data) {
    return { status: "not-found" };
  }

  const patient = mapPatientRow(data, access.organizationId);
  if (!patient) {
    return { status: "error" };
  }

  return { status: "ok", patient };
}
