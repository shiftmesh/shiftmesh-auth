"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getOperatorContext } from "@/lib/auth/membership";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  eligibilityCaseIsEditable,
  prepareEligibilitySave,
  type EligibilitySaveMode,
} from "@/lib/vob/eligibility";

const CASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VOB_CODE = /^VOB-[0-9]+$/;

/** Saves eligibility on the existing case. Does not create a case or edit coverage. */
export async function saveVobEligibilityDraft(formData: FormData) {
  await saveEligibility(formData, "draft");
}

/** Marks the eligibility checklist item complete after required findings are present. */
export async function completeVobEligibility(formData: FormData) {
  await saveEligibility(formData, "complete");
}

async function saveEligibility(formData: FormData, mode: EligibilitySaveMode) {
  const rawCode = formData.get("vobCode");
  const rawCaseId = formData.get("vobCaseId");
  const vobCode = typeof rawCode === "string" && VOB_CODE.test(rawCode) ? rawCode : null;
  const caseId = typeof rawCaseId === "string" && CASE_ID.test(rawCaseId) ? rawCaseId : null;
  const destination = vobCode ? `/vob/${vobCode}` : "/vob";
  if (!vobCode || !caseId) {
    redirect(`${destination}?eligibility=invalid`);
  }

  const membership = await getOperatorContext();
  if (membership.status !== "ok" || membership.operator.role === "scheduler") {
    redirect(`${destination}?eligibility=access`);
  }

  const prepared = prepareEligibilitySave(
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
  if (!prepared.ok) {
    redirect(`${destination}?eligibility=invalid`);
  }

  const supabase = await createServerSupabaseClient();
  const { data: existing, error: existingError } = await supabase
    .from("vob_cases")
    .select("id, queue_status, completed_at")
    .eq("id", caseId)
    .eq("organization_id", membership.operator.organizationId)
    .eq("vob_code", vobCode)
    .maybeSingle();
  if (existingError || !existing) {
    redirect(`${destination}?eligibility=invalid`);
  }
  const completedAt =
    typeof existing.completed_at === "string" && existing.completed_at.length > 0
      ? existing.completed_at
      : null;
  if (!eligibilityCaseIsEditable(existing.queue_status, completedAt)) {
    redirect(`${destination}?eligibility=closed`);
  }

  const eligibility = prepared.eligibility;
  const { data, error } = await supabase.rpc("save_vob_eligibility", {
    p_organization_id: membership.operator.organizationId,
    p_vob_case_id: caseId,
    p_eligibility_status: eligibility.eligibilityStatus,
    p_effective_on: eligibility.effectiveOn,
    p_termination_on: eligibility.terminationOn,
    p_coverage_status_text: eligibility.coverageStatusText,
    p_verification_source: eligibility.verificationSource,
    p_reference_number: eligibility.referenceNumber,
    p_complete: mode === "complete",
  });
  const expected = mode === "complete" ? "complete" : "needs_review";
  if (error || data !== expected) {
    const code = error && typeof error === "object" && "code" in error ? error.code : "";
    if (code === "P0001" || code === "23514") {
      redirect(`${destination}?eligibility=invalid`);
    }
    if (code === "42501") {
      redirect(`${destination}?eligibility=access`);
    }
    if (code === "P0003") {
      redirect(`${destination}?eligibility=closed`);
    }
    redirect(`${destination}?eligibility=failed`);
  }

  revalidatePath("/vob");
  revalidatePath(destination);
  redirect(`${destination}?eligibility=${mode === "complete" ? "complete" : "draft"}`);
}
