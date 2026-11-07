/**
 * A packet draft is not a payer submission and not an approval.
 * Lines carry codes, dates, and opaque references. They do not carry clinical narratives.
 */

export const PACKET_DISPOSITIONS = [
  "submission_ready",
  "not_required",
  "blocked",
  "unavailable",
] as const;

export type PacketDisposition = (typeof PACKET_DISPOSITIONS)[number];

export const PACKET_EXCEPTIONS = [
  "incomplete",
  "unknown",
  "outdated",
  "conflicting",
  "eligibility",
] as const;

export type PacketExceptionKind = (typeof PACKET_EXCEPTIONS)[number];

export const PACKET_LINE_KINDS = [
  "verified_fact",
  "simulated_rule",
  "missing",
  "clinical_review",
] as const;

export type PacketLineKind = (typeof PACKET_LINE_KINDS)[number];

export type PacketLine = {
  kind: PacketLineKind;
  label: string;
  value: string;
};

export type PacketEligibility =
  | {
      state: "verified";
      status: "active" | "inactive";
      coverageReference: string;
    }
  | {
      state: "unverified";
      status: "pending" | "unable_to_verify";
      coverageReference: string;
    }
  | { state: "unavailable" };

export type PacketAudit = {
  source: "prior-authorization-packet";
  disposition: PacketDisposition;
  requirementAdapterId: string | null;
  documentationAdapterId: string | null;
  ruleIds: readonly string[];
};

export type PacketDraft = {
  organizationId: string;
  caseCode: string;
  disposition: PacketDisposition;
  exception: PacketExceptionKind | null;
  reason: string;
  serviceName: string | null;
  procedureCode: string | null;
  serviceDate: string | null;
  evidenceReferences: readonly string[];
  missingItemCodes: readonly string[];
  lines: readonly PacketLine[];
  packetKey: string;
  evaluatedAt: string;
  submissionReady: boolean;
  submitsAuthorization: false;
  recordsApproval: false;
  authorizesBilling: false;
  audit: PacketAudit;
};
