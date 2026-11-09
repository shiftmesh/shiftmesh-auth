import { HIPAA_CERTIFICATION_CLAIMED, REAL_PAYER_OPERATIONS_ENABLED } from "@/lib/payer/gate";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const APPLICATION_ROLE_REQUIREMENTS = [
  {
    role: "administrator",
    leastPrivilege: "Organization administration, governance decisions, and operational work.",
    governanceAccess: "read-write",
  },
  {
    role: "manager",
    leastPrivilege: "Operational work in one organization. No governance maintenance.",
    governanceAccess: "none",
  },
  {
    role: "vob_pa_specialist",
    leastPrivilege: "Verification and authorization operations in one organization.",
    governanceAccess: "none",
  },
  {
    role: "scheduler",
    leastPrivilege: "No operational reads and no governance access.",
    governanceAccess: "none",
  },
] as const;

export const SERVICE_IDENTITY_REQUIREMENTS = [
  {
    identity: "anon",
    leastPrivilege: "No table, function, or governance access.",
  },
  {
    identity: "authenticated",
    leastPrivilege: "Own organization through row-level security. Governance writes only for an administrator.",
  },
  {
    identity: "service_role",
    leastPrivilege: "No application grant on payer or governance tables.",
  },
  {
    identity: "eligibility_worker",
    leastPrivilege: "No payer ledger, governance, or schema creation grant.",
  },
  {
    identity: "eligibility_worker_definer",
    leastPrivilege: "Eligibility function owner only. Schema CREATE stays revoked.",
  },
] as const;

export const INCIDENT_CATEGORIES = [
  "unauthorized_access",
  "suspected_phi_exposure",
  "credential_compromise",
  "system_misuse",
] as const;

export const INCIDENT_SEVERITIES = ["low", "moderate", "high", "critical"] as const;

export const INCIDENT_STAGES = ["detect", "contain", "investigate", "recover", "document"] as const;

export const ORGANIZATIONAL_CONTROLS = [
  "business_associate_agreement",
  "security_risk_analysis",
  "workforce_training",
  "breach_assessment_procedure",
  "vendor_oversight",
  "backup_disaster_recovery",
  "storage_safeguards",
] as const;

export type OrganizationalControl = (typeof ORGANIZATIONAL_CONTROLS)[number];

export type MemberFact = {
  memberId: string;
  organizationId: string;
  role: string;
  status: string;
  createdOn: string;
};

export type ExcessiveGrant = {
  identity: string;
  privilege: string;
  objectName: string;
};

export type SecurityFacts = {
  organizationId: string;
  evaluatedOn: string;
  retention: { retentionDays: number; decidedOn: string } | null;
  incidentOwnerMemberId: string | null;
  attestations: readonly {
    controlKey: string;
    attestedOn: string;
    reviewDueOn: string | null;
  }[];
  members: readonly MemberFact[];
  excessiveGrants: readonly ExcessiveGrant[];
  catalogGrantsChecked: boolean;
};

export type GovernanceCode =
  | "missing_retention_policy"
  | "missing_incident_owner"
  | "missing_baa"
  | "missing_security_risk_assessment"
  | "missing_access_review"
  | "overdue_access_review"
  | "pending_account_review"
  | "excessive_privilege"
  | "missing_organizational_control";

export type GovernanceItem = {
  code: GovernanceCode;
  subject: string;
  summary: string;
};

export type ReadinessStatus = "implemented" | "missing" | "approval_dependent";

export type SecurityReport = {
  available: boolean;
  hipaaCertificationClaimed: false;
  realPayerOperationsEnabled: false;
  notifiesPatients: false;
  notifiesRegulators: false;
  dormancyDetermined: false;
  catalogGrantsChecked: boolean;
  retention: {
    present: boolean;
    retentionDays: number | null;
    decidedOn: string | null;
    deletionExecuted: false;
    triggerDisabled: false;
  };
  incident: {
    frameworkImplemented: true;
    ownerAssigned: boolean;
    categories: readonly string[];
    severities: readonly string[];
    stages: readonly string[];
  };
  controls: readonly { key: string; status: ReadinessStatus; basis: "technical" | "organizational" }[];
  accessReview: {
    members: readonly { memberId: string; role: string; status: string; createdOn: string; review: "none" | "administrator" }[];
  };
  items: readonly GovernanceItem[];
};

export function canAdministerSecurity(role: string) {
  return role === "administrator";
}

export function incidentResponseFramework() {
  return {
    categories: INCIDENT_CATEGORIES,
    severities: INCIDENT_SEVERITIES,
    stages: INCIDENT_STAGES,
    notifiesPatients: false as const,
    notifiesRegulators: false as const,
    ownerInvented: false as const,
  };
}

export function buildSecurityReport(facts: SecurityFacts): SecurityReport {
  const closed = {
    hipaaCertificationClaimed: HIPAA_CERTIFICATION_CLAIMED,
    realPayerOperationsEnabled: REAL_PAYER_OPERATIONS_ENABLED,
    notifiesPatients: false as const,
    notifiesRegulators: false as const,
    dormancyDetermined: false as const,
    deletionExecuted: false as const,
    triggerDisabled: false as const,
  };
  if (!UUID.test(facts.organizationId) || !DATE.test(facts.evaluatedOn)) {
    return emptyReport(facts.catalogGrantsChecked, closed);
  }

  const retention = interpretRetention(facts.retention);
  const attestations = new Map(
    facts.attestations
      .filter((item) => DATE.test(item.attestedOn))
      .map((item) => [item.controlKey, item]),
  );
  const accessReview = attestations.get("access_review") ?? null;
  const members = facts.members.filter(
    (member) => member.organizationId === facts.organizationId && UUID.test(member.memberId),
  );
  const items = governanceItems({
    retention,
    ownerAssigned: UUID.test(facts.incidentOwnerMemberId ?? ""),
    attestations,
    accessReview,
    evaluatedOn: facts.evaluatedOn,
    members,
    excessiveGrants: facts.excessiveGrants,
  });

  return {
    available: true,
    hipaaCertificationClaimed: closed.hipaaCertificationClaimed,
    realPayerOperationsEnabled: closed.realPayerOperationsEnabled,
    notifiesPatients: false,
    notifiesRegulators: false,
    dormancyDetermined: false,
    catalogGrantsChecked: facts.catalogGrantsChecked,
    retention: {
      present: retention.present,
      retentionDays: retention.retentionDays,
      decidedOn: retention.decidedOn,
      deletionExecuted: false,
      triggerDisabled: false,
    },
    incident: {
      frameworkImplemented: true,
      ownerAssigned: UUID.test(facts.incidentOwnerMemberId ?? ""),
      categories: INCIDENT_CATEGORIES,
      severities: INCIDENT_SEVERITIES,
      stages: INCIDENT_STAGES,
    },
    controls: readinessControls(retention.present, attestations),
    accessReview: {
      members: members.map((member) => ({
        memberId: member.memberId,
        role: member.role,
        status: member.status,
        createdOn: DATE.test(member.createdOn) ? member.createdOn : "",
        review: member.status === "active" ? "none" : "administrator",
      })),
    },
    items,
  };
}

function interpretRetention(policy: SecurityFacts["retention"]) {
  if (!policy || !Number.isInteger(policy.retentionDays) || policy.retentionDays < 1 || policy.retentionDays > 3650) {
    return { present: false, retentionDays: null, decidedOn: null };
  }
  if (!DATE.test(policy.decidedOn)) {
    return { present: false, retentionDays: null, decidedOn: null };
  }
  return { present: true, retentionDays: policy.retentionDays, decidedOn: policy.decidedOn };
}

function readinessControls(
  retentionPresent: boolean,
  attestations: Map<string, { controlKey: string; attestedOn: string; reviewDueOn: string | null }>,
): SecurityReport["controls"] {
  const organizational = ORGANIZATIONAL_CONTROLS.map((key) => ({
    key,
    status: (attestations.has(key) ? "implemented" : "missing") as ReadinessStatus,
    basis: "organizational" as const,
  }));
  return [
    { key: "access_controls", status: "implemented", basis: "technical" },
    { key: "audit_controls", status: "implemented", basis: "technical" },
    { key: "transmission_safeguards", status: "implemented", basis: "technical" },
    { key: "incident_response_framework", status: "implemented", basis: "technical" },
    {
      key: "data_retention",
      status: retentionPresent ? "implemented" : "missing",
      basis: "organizational",
    },
    ...organizational,
  ];
}

function governanceItems(input: {
  retention: { present: boolean };
  ownerAssigned: boolean;
  attestations: Map<string, { controlKey: string; attestedOn: string; reviewDueOn: string | null }>;
  accessReview: { controlKey: string; attestedOn: string; reviewDueOn: string | null } | null;
  evaluatedOn: string;
  members: readonly MemberFact[];
  excessiveGrants: readonly ExcessiveGrant[];
}): GovernanceItem[] {
  const items: GovernanceItem[] = [];
  if (!input.retention.present) {
    items.push({
      code: "missing_retention_policy",
      subject: "payer_operation_audit",
      summary: "No administrator has recorded a retention period for the payer audit ledger.",
    });
  }
  if (!input.ownerAssigned) {
    items.push({
      code: "missing_incident_owner",
      subject: "incident_response",
      summary: "No incident owner is assigned. The framework does not invent one.",
    });
  }
  if (!input.attestations.has("business_associate_agreement")) {
    items.push({
      code: "missing_baa",
      subject: "business_associate_agreement",
      summary: "No business associate agreement attestation is recorded.",
    });
  }
  if (!input.attestations.has("security_risk_analysis")) {
    items.push({
      code: "missing_security_risk_assessment",
      subject: "security_risk_analysis",
      summary: "No security risk analysis attestation is recorded.",
    });
  }
  if (!input.accessReview) {
    items.push({
      code: "missing_access_review",
      subject: "access_review",
      summary: "No access-review date is recorded.",
    });
  } else if (input.accessReview.reviewDueOn && DATE.test(input.accessReview.reviewDueOn) && input.accessReview.reviewDueOn < input.evaluatedOn) {
    items.push({
      code: "overdue_access_review",
      subject: "access_review",
      summary: "The recorded access-review date is before the evaluation date.",
    });
  }
  for (const key of ORGANIZATIONAL_CONTROLS) {
    if (key === "business_associate_agreement" || key === "security_risk_analysis") continue;
    if (!input.attestations.has(key)) {
      items.push({
        code: "missing_organizational_control",
        subject: key,
        summary: `No attestation is recorded for ${key.replaceAll("_", " ")}.`,
      });
    }
  }
  const seenMembers = new Set<string>();
  for (const member of input.members) {
    if (member.status === "active" || seenMembers.has(member.memberId)) continue;
    seenMembers.add(member.memberId);
    items.push({
      code: "pending_account_review",
      subject: member.memberId,
      summary: "This membership is not active and needs administrator review. It was not revoked automatically.",
    });
  }
  const seenGrants = new Set<string>();
  for (const grant of input.excessiveGrants) {
    const subject = `${grant.identity}:${grant.privilege}:${grant.objectName}`;
    if (seenGrants.has(subject)) continue;
    seenGrants.add(subject);
    items.push({
      code: "excessive_privilege",
      subject,
      summary: "A service identity has a privilege outside its least-privilege requirement.",
    });
  }
  return items;
}

function emptyReport(catalogGrantsChecked: boolean, closed: {
  hipaaCertificationClaimed: false;
  realPayerOperationsEnabled: false;
}): SecurityReport {
  return {
    available: false,
    hipaaCertificationClaimed: closed.hipaaCertificationClaimed,
    realPayerOperationsEnabled: closed.realPayerOperationsEnabled,
    notifiesPatients: false,
    notifiesRegulators: false,
    dormancyDetermined: false,
    catalogGrantsChecked,
    retention: {
      present: false,
      retentionDays: null,
      decidedOn: null,
      deletionExecuted: false,
      triggerDisabled: false,
    },
    incident: {
      frameworkImplemented: true,
      ownerAssigned: false,
      categories: INCIDENT_CATEGORIES,
      severities: INCIDENT_SEVERITIES,
      stages: INCIDENT_STAGES,
    },
    controls: [],
    accessReview: { members: [] },
    items: [],
  };
}
