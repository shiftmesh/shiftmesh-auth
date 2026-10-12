import { getOperatorContext } from "@/lib/auth/membership";
import {
  CURRENT_COVERAGE_COLUMNS,
  interpretCoverageRows,
  type PatientCoverageResult,
} from "@/lib/patients/coverage";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Server-only read of current primary and secondary rows in public.insurance_coverages.
 * Uses the cookie session and publishable key. No service-role client and no writes.
 * The select list omits member_id, group_number, and subscriber_relationship.
 */

export async function listCurrentPatientCoverages(
  patientId: string,
): Promise<PatientCoverageResult> {
  if (patientId.trim().length === 0) {
    return { status: "error" };
  }

  const lookup = await getOperatorContext();
  if (lookup.status !== "ok") {
    return { status: lookup.status };
  }

  if (lookup.operator.role === "scheduler") {
    return { status: "restricted" };
  }

  let supabase;
  try {
    supabase = await createServerSupabaseClient();
  } catch {
    return { status: "error" };
  }

  const organizationId = lookup.operator.organizationId;
  const { data, error } = await supabase
    .from("insurance_coverages")
    .select(CURRENT_COVERAGE_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("patient_id", patientId)
    .is("superseded_at", null)
    .in("coverage_rank", [1, 2])
    .order("coverage_rank", { ascending: true });

  return interpretCoverageRows(data, error, organizationId, patientId);
}
