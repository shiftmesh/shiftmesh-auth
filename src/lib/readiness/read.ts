import { getOperatorContext } from "@/lib/auth/membership";
import { buildReadinessReport, type ReadinessReport } from "@/lib/readiness/report";
import { readRows } from "@/lib/read-retry";
import { canAdministerSecurity } from "@/lib/security/governance";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type ReadinessResult =
  | { status: "unauthenticated" | "restricted" | "unavailable" }
  | { status: "ok"; report: ReadinessReport };

export async function loadReadinessReport(): Promise<ReadinessResult> {
  const access = await getOperatorContext();
  if (access.status === "unauthenticated") return { status: "unauthenticated" };
  if (access.status !== "ok" || !canAdministerSecurity(access.operator.role)) {
    return { status: "restricted" };
  }
  const supabase = await createServerSupabaseClient();
  const attestations = await readRows(() =>
    supabase
      .from("security_control_attestations")
      .select("control_key")
      .eq("organization_id", access.operator.organizationId),
  );
  if (attestations.error) return { status: "unavailable" };
  const keys = new Set(
    (Array.isArray(attestations.data) ? attestations.data : []).flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const key = (row as { control_key?: unknown }).control_key;
      return typeof key === "string" ? [key] : [];
    }),
  );
  return {
    status: "ok",
    report: buildReadinessReport({
      businessAssociateAgreementRecorded: keys.has("business_associate_agreement"),
      securityRiskAnalysisRecorded: keys.has("security_risk_analysis"),
    }),
  };
}
