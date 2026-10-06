import { isAppRole, roleLabel, type AppRole } from "@/lib/auth/roles";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type OperatorContext = {
  userId: string;
  displayName: string;
  role: AppRole;
  roleLabel: string;
  organizationId: string;
  organizationName: string;
  organizationDisplayName: string;
};

export type OperatorLookup =
  | { status: "unauthenticated" }
  | { status: "no-membership" }
  | { status: "error" }
  | { status: "ok"; operator: OperatorContext };

function asRecord(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function embeddedRecord(value: unknown) {
  if (Array.isArray(value)) {
    return asRecord(value[0]);
  }
  return asRecord(value);
}

function textField(record: Record<string, unknown> | null, key: string) {
  const value = record?.[key];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Loads the signed-in person's profile, active membership, organization, and role.
 * Role comes from organization_members under RLS, not from JWT user metadata.
 */
export async function getOperatorContext(): Promise<OperatorLookup> {
  const supabase = await createServerSupabaseClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;

  if (claimsError || !userId) {
    return { status: "unauthenticated" };
  }

  const { data, error } = await supabase
    .from("organization_members")
    .select(
      `
        id,
        role,
        status,
        organization_id,
        profiles!inner ( display_name ),
        organizations!inner ( id, name, display_name )
      `,
    )
    .eq("profile_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .limit(1);

  if (error) {
    return { status: "error" };
  }

  const membership = asRecord(Array.isArray(data) ? data[0] : null);
  if (!membership) {
    return { status: "no-membership" };
  }

  const role = textField(membership, "role");
  const profile = embeddedRecord(membership.profiles);
  const organization = embeddedRecord(membership.organizations);
  const displayName = textField(profile, "display_name");
  const organizationId = textField(organization, "id");
  const organizationName = textField(organization, "name");
  const organizationDisplayName = textField(organization, "display_name");

  if (
    !isAppRole(role) ||
    !displayName ||
    !organizationId ||
    !organizationName ||
    !organizationDisplayName
  ) {
    return { status: "error" };
  }

  return {
    status: "ok",
    operator: {
      userId,
      displayName,
      role,
      roleLabel: roleLabel(role),
      organizationId,
      organizationName,
      organizationDisplayName,
    },
  };
}
