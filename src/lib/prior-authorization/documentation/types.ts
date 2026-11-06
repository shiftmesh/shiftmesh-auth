/**
 * Documentation readiness is not a payer decision.
 * Item codes and opaque references are the only evidence carried into a proposal.
 */

export const DOCUMENT_READINESS = ["complete", "incomplete", "unknown"] as const;

export type DocumentReadiness = (typeof DOCUMENT_READINESS)[number];

export const DOCUMENT_EXCEPTIONS = [
  "incomplete",
  "unknown",
  "outdated",
  "conflicting",
] as const;

export type DocumentExceptionKind = (typeof DOCUMENT_EXCEPTIONS)[number];

export const DOCUMENT_INDICATOR_STATUSES = ["complete", "missing", "not_required"] as const;

export type DocumentIndicatorStatus = (typeof DOCUMENT_INDICATOR_STATUSES)[number];

export type DocumentIndicator = {
  reference: string;
  itemCode: string;
  status: DocumentIndicatorStatus;
};

export type DocumentationInquiry = {
  organizationId: string;
  serviceName: string | null;
  procedureCode: string | null;
  serviceDate: string | null;
  documents: readonly DocumentIndicator[];
};

export type DocumentationRequirement = {
  itemCode: string;
};

export type DocumentationRule = {
  id: string;
  version: string;
  serviceName: string;
  procedureCode: string | null;
  effectiveOn: string;
  expiresOn: string | null;
  requiredItems: readonly DocumentationRequirement[];
  evidenceReference: string;
};

export type DocumentationRuleAdapter = {
  id: string;
  listRules(): readonly DocumentationRule[];
};

export type DocumentationProposal = {
  organizationId: string;
  readiness: DocumentReadiness;
  exception: DocumentExceptionKind | null;
  reason: string;
  missingItemCodes: readonly string[];
  ruleId: string | null;
  ruleVersion: string | null;
  evidenceReferences: readonly string[];
  evaluatedAt: string;
  adapterId: string;
  authorizesBilling: false;
  recordsApproval: false;
  recordsSubmission: false;
};
