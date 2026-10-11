import { getOperatorContext } from "@/lib/auth/membership";
import {
  readCurrentCoverages,
  type CoverageReaderClient,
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

  // The PostgREST builder's generics are too deep to assign to CoverageReaderClient.
  // readCurrentCoverages still owns the table, columns, and filters.
  return readCurrentCoverages(
    supabase as unknown as CoverageReaderClient,
    lookup.operator.organizationId,
    patientId,
  );
}
