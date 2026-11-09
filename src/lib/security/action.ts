"use server";

import { revalidatePath } from "next/cache";

import { getOperatorContext } from "@/lib/auth/membership";
import { canAdministerSecurity, ORGANIZATIONAL_CONTROLS } from "@/lib/security/governance";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function recordRetentionAction(formData: FormData) {
  const organizationId = await administratorOrganization();
  if (!organizationId) return;
  const days = Number(formData.get("retentionDays"));
  const decidedOn = text(formData, "decidedOn");
  if (!Number.isInteger(days) || days < 1 || days > 3650 || !DATE.test(decidedOn)) return;
  const supabase = await createServerSupabaseClient();
  await supabase.rpc("record_security_retention_policy", {
    p_organization_id: organizationId,
    p_retention_days: days,
    p_decided_on: decidedOn,
  });
  revalidatePath("/security");
}

export async function authorizeMaintenanceAction() {
  const organizationId = await administratorOrganization();
  if (!organizationId) return;
  const supabase = await createServerSupabaseClient();
  await supabase.rpc("authorize_security_audit_maintenance", {
    p_organization_id: organizationId,
  });
  revalidatePath("/security");
}

export async function assignIncidentOwnerAction(formData: FormData) {
  const organizationId = await administratorOrganization();
  if (!organizationId) return;
  const ownerMemberId = text(formData, "ownerMemberId");
  const assignedOn = text(formData, "assignedOn");
  if (!UUID.test(ownerMemberId) || !DATE.test(assignedOn)) return;
  const supabase = await createServerSupabaseClient();
  await supabase.rpc("assign_security_incident_owner", {
    p_organization_id: organizationId,
    p_owner_member_id: ownerMemberId,
    p_assigned_on: assignedOn,
  });
  revalidatePath("/security");
}

export async function attestControlAction(formData: FormData) {
  const organizationId = await administratorOrganization();
  if (!organizationId) return;
  const controlKey = text(formData, "controlKey");
  const attestedOn = text(formData, "attestedOn");
  const due = text(formData, "reviewDueOn");
  const allowed =
    controlKey === "access_review" ||
    ORGANIZATIONAL_CONTROLS.some((key) => key === controlKey);
  if (!allowed || !DATE.test(attestedOn)) return;
  const supabase = await createServerSupabaseClient();
  await supabase.rpc("attest_security_control", {
    p_organization_id: organizationId,
    p_control_key: controlKey,
    p_attested_on: attestedOn,
    p_review_due_on: controlKey === "access_review" && DATE.test(due) ? due : null,
  });
  revalidatePath("/security");
}

async function administratorOrganization() {
  const access = await getOperatorContext();
  if (access.status !== "ok" || !canAdministerSecurity(access.operator.role)) return null;
  return access.operator.organizationId;
}

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}
