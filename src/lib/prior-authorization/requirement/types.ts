/**
 * A proposal is not a payer decision. It never records approval, submission, or billing.
 * Real payer adapters can replace the catalog without changing this result shape.
 */

export const REQUIREMENT_ANSWERS = ["required", "not_required", "unknown"] as const;

export type RequirementAnswer = (typeof REQUIREMENT_ANSWERS)[number];

export const REQUIREMENT_EXCEPTIONS = [
  "incomplete",
  "unknown",
  "outdated",
  "conflicting",
] as const;

export type RequirementExceptionKind = (typeof REQUIREMENT_EXCEPTIONS)[number];

export type RequirementInquiry = {
  organizationId: string;
  payerName: string | null;
  planType: string | null;
  serviceName: string | null;
  procedureCode: string | null;
  serviceDate: string | null;
  prerequisites: readonly string[];
};

export type PayerRequirementRule = {
  id: string;
  version: string;
  payerName: string;
  planType: string | null;
  serviceName: string;
  procedureCode: string;
  effectiveOn: string;
  expiresOn: string | null;
  prerequisites: readonly string[];
  answer: Exclude<RequirementAnswer, "unknown">;
  evidenceReference: string;
};

export type PayerRequirementAdapter = {
  id: string;
  listRules(): readonly PayerRequirementRule[];
};

export type RequirementProposal = {
  organizationId: string;
  answer: RequirementAnswer;
  exception: RequirementExceptionKind | null;
  reason: string;
  ruleId: string | null;
  ruleVersion: string | null;
  evidenceReferences: readonly string[];
  unmetPrerequisites: readonly string[];
  evaluatedAt: string;
  adapterId: string;
  authorizesBilling: false;
  recordsApproval: false;
  recordsSubmission: false;
};
