"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getOperatorContext } from "@/lib/auth/membership";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/** Only fictional development records. Database RPC enforces RLS and atomicity. */
export async function startVobVerification(formData: FormData) {
  const coverageId = formData.get("coverageId");
  if (typeof coverageId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(coverageId)) {
    redirect("/vob?startError=invalid");
  }
  const membership = await getOperatorContext();
  if (membership.status !== "ok" ||
      membership.operator.role === "scheduler") {
    redirect("/vob?startError=access");
  }
  const supabase = await createServerSupabaseClient();
  // Validate the selected policy in the currently displayed organization.
  const { data: coverage, error: coverageError } = await supabase
    .from("insurance_coverages")
    .select("id")
    .eq("id", coverageId)
    .eq("organization_id", membership.operator.organizationId)
    .is("superseded_at", null)
    .in("coverage_rank", [1, 2])
    .maybeSingle();
  if (coverageError || !coverage) {
    redirect("/vob?startError=invalid");
  }
  const { data, error } = await supabase.rpc("start_vob_verification", {
    p_coverage_id: coverageId,
    p_organization_id: membership.operator.organizationId,
  });
  if (error || typeof data !== "string" || !/^VOB-[0-9]+$/.test(data)) {
    redirect("/vob?startError=failed");
  }
  revalidatePath("/vob");
  redirect(`/vob/${data}`);
}
