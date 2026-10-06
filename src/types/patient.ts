import type { ActionPriority } from "@/types/dashboard";

/**
 * Operational patient records for authorization workflows.
 * DEVELOPMENT DATA ONLY — NO REAL PHI.
 * This is not an EHR chart. Do not add clinical notes or real identifiers.
 */

export type VobStatus =
  | "Not Started"
  | "In Progress"
  | "Verified"
  | "Unable to Verify";

export type AuthorizationStatus =
  | "Not Required"
  | "Not Started"
  | "Documentation Required"
  | "Ready for Submission"
  | "Submitted"
  | "Additional Information Requested"
  | "Approved"
  | "Partially Approved"
  | "Denied";

export type DocumentStatus = "Received" | "Missing" | "Needs Review" | "Not Required";

export type ProfileTab =
  | "overview"
  | "insurance"
  | "vob"
  | "authorization"
  | "documents"
  | "activity";

export type PatientInsurance = {
  primaryPayer: string;
  demoMemberId: string;
  demoGroupNumber: string;
  planType: string;
  subscriberRelationship: string;
  eligibilityStatus: string;
  effectiveDate: string;
  coverageStatus: string;
  lastVerified: string;
};

export type PatientVobSummary = {
  eligibility: string;
  planStatus: string;
  behavioralHealthCoverage: string;
  copay: string;
  coinsurance: string;
  deductible: string;
  deductibleRemaining: string;
  oopMaximum: string;
  oopRemaining: string;
  priorAuthRequired: string;
  referralRequired: string;
  lastVerified: string;
  verificationSource: string;
};

export type PatientAuthorizationSummary = {
  status: AuthorizationStatus;
  authorizationNumber: string;
  service: string;
  requestedUnits: number;
  approvedUnits: number;
  usedUnits: number;
  remainingUnits: number;
  effectiveDate: string;
  expirationDate: string;
  payerReference: string;
  lastPayerFollowUp: string;
};

export type NextRequiredAction = {
  summary: string;
  priority: ActionPriority;
  owner: string;
  dueDate: string;
};

export type DocumentChecklistItem = {
  id: string;
  name: string;
  status: DocumentStatus;
};

export type PatientActivityItem = {
  id: string;
  event: string;
  timestamp: string;
  staffMember: string;
  description: string;
};

export type OperationalPatient = {
  id: string;
  displayName: string;
  program: string;
  lastUpdated: string;
  insurance: PatientInsurance;
  vobStatus: VobStatus;
  vob: PatientVobSummary;
  authorizationStatus: AuthorizationStatus;
  authorization: PatientAuthorizationSummary;
  nextAction: NextRequiredAction;
  documents: DocumentChecklistItem[];
  documentCompletenessPercent: number;
  activity: PatientActivityItem[];
};

export const PROFILE_TABS: { id: ProfileTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "insurance", label: "Insurance" },
  { id: "vob", label: "VOB" },
  { id: "authorization", label: "Authorization" },
  { id: "documents", label: "Documents" },
  { id: "activity", label: "Activity" },
];
