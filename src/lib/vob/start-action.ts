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
  const { data, error } = await supabase.rpc("start_vob_verification", {
    p_coverage_id: coverageId,
  });
  if (error || typeof data !== "string" || !/^VOB-[0-9]+$/.test(data)) {
    redirect("/vob?startError=failed");
  }
  revalidatePath("/vob");
  redirect(`/vob/${data}`);
}
