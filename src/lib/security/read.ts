import { getOperatorContext } from "@/lib/auth/membership";
import { readRows } from "@/lib/read-retry";
import {
  buildSecurityReport,
  canAdministerSecurity,
  type SecurityFacts,
  type SecurityReport,
} from "@/lib/security/governance";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type SecurityReadResult =
  | { status: "unauthenticated" | "restricted" | "unavailable" }
  | {
      status: "ok";
      report: SecurityReport;
      administrators: readonly { memberId: string }[];
    };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadSecurityReport(): Promise<SecurityReadResult> {
  const access = await getOperatorContext();
  if (access.status === "unauthenticated") return { status: "unauthenticated" };
  if (access.status !== "ok" || !canAdministerSecurity(access.operator.role)) {
    return { status: "restricted" };
  }

  const supabase = await createServerSupabaseClient();
  const organizationId = access.operator.organizationId;
  const [retention, incident, attestations, members] = await Promise.all([
    readRows(() =>
      supabase
        .from("security_retention_policies")
        .select("retention_days, decided_on")
        .eq("organization_id", organizationId)
        .maybeSingle(),
    ),
    readRows(() =>
      supabase
        .from("security_incident_assignments")
        .select("owner_member_id")
        .eq("organization_id", organizationId)
        .maybeSingle(),
    ),
    readRows(() =>
      supabase
        .from("security_control_attestations")
        .select("control_key, attested_on, review_due_on")
        .eq("organization_id", organizationId),
    ),
    readRows(() =>
      supabase
        .from("organization_members")
        .select("id, role, status, created_at")
        .eq("organization_id", organizationId),
    ),
  ]);
  if (retention.error || incident.error || attestations.error || members.error) {
    return { status: "unavailable" };
  }

  const facts: SecurityFacts = {
    organizationId,
    evaluatedOn: evaluationDate(),
    retention: retentionFact(retention.data),
    incidentOwnerMemberId: textField(asRecord(incident.data), "owner_member_id"),
    attestations: attestationFacts(attestations.data),
    members: memberFacts(members.data, organizationId),
    excessiveGrants: [],
    catalogGrantsChecked: false,
  };
  const report = buildSecurityReport(facts);
  if (!report.available) return { status: "unavailable" };
  return {
    status: "ok",
    report,
    administrators: facts.members
      .filter((member) => member.role === "administrator" && member.status === "active")
      .map((member) => ({ memberId: member.memberId })),
  };
}

function evaluationDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
}

function retentionFact(data: unknown): SecurityFacts["retention"] {
  const record = asRecord(data);
  const rawDays = record?.retention_days;
  const days = typeof rawDays === "number" ? rawDays : Number(rawDays);
  const decidedOn = textField(record, "decided_on");
  if (!Number.isInteger(days) || !DATE.test(decidedOn)) return null;
  return { retentionDays: days, decidedOn };
}

function attestationFacts(data: unknown): SecurityFacts["attestations"] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const record = asRecord(row);
    const controlKey = textField(record, "control_key");
    const attestedOn = textField(record, "attested_on");
    const due = textField(record, "review_due_on");
    if (!controlKey || !DATE.test(attestedOn)) return [];
    return [{ controlKey, attestedOn, reviewDueOn: DATE.test(due) ? due : null }];
  });
}

function memberFacts(data: unknown, organizationId: string): SecurityFacts["members"] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const record = asRecord(row);
    const memberId = textField(record, "id");
    const role = textField(record, "role");
    const status = textField(record, "status");
    const createdAt = textField(record, "created_at");
    if (!UUID.test(memberId) || !role || !status) return [];
    return [
      {
        memberId,
        organizationId,
        role,
        status,
        createdOn: createdAt.slice(0, 10),
      },
    ];
  });
}

function asRecord(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function textField(record: Record<string, unknown> | null, key: string) {
  const value = record?.[key];
  return typeof value === "string" ? value : "";
}
