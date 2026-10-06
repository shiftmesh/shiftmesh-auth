import type { ActionPriority, ExpirationRisk } from "@/types/dashboard";
import type { NextRequiredAction } from "@/types/patient";
import type { PaRequirementAnswer } from "@/types/vob-workspace";

/**
 * Prior Authorization Workspace operational model.
 * DEVELOPMENT DATA ONLY — NO REAL PHI.
 */

export type PriorAuthorizationStatus =
  | "draft"
  | "submitted"
  | "pending"
  | "approved"
  | "denied"
  | "needs_info";

export type PriorAuthorizationId = string;

/** @deprecated Legacy stub. Use PriorAuthorizationCase. */
export type PriorAuthorization = {
  id: PriorAuthorizationId;
  patientId: string;
  payerName: string;
  serviceDescription: string;
  status: PriorAuthorizationStatus;
};

export type PaQueueStatus =
  | "Documentation Required"
  | "Ready for Review"
  | "Ready for Submission"
  | "Submitted"
  | "Payer Review"
  | "Additional Information Requested"
  | "Approved"
  | "Partial Approval"
  | "Denied"
  | "Expiring Soon"
  | "Expired"
  | "Reauthorization Needed";

export type PaDocStatus = "Complete" | "Missing" | "Not Required";

export type PaStageId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type PaStageState = "complete" | "current" | "upcoming" | "blocked";

export const PA_STAGES: { id: PaStageId; label: string }[] = [
  { id: 1, label: "Authorization Requirement" },
  { id: 2, label: "Documentation" },
  { id: 3, label: "Review" },
  { id: 4, label: "Submission" },
  { id: 5, label: "Payer Review" },
  { id: 6, label: "Decision" },
  { id: 7, label: "Utilization" },
  { id: 8, label: "Reauthorization" },
];

export type PaDocumentItem = {
  id: string;
  name: string;
  status: PaDocStatus;
};

export type PaRequirement = {
  required: PaRequirementAnswer;
  evidenceSource: string;
  verificationDate: string;
  verifiedBy: string;
  payerReference: string;
};

export type PaReview = {
  status: "Not started" | "In review" | "Complete";
  reviewedBy: string;
  reviewDate: string;
  reviewNotes: string;
};

export type PaSubmission = {
  submitted: boolean;
  submissionDate: string;
  submissionMethod: string;
  payer: string;
  confirmationNumber: string;
  submittedBy: string;
  followUpDue: string;
};

export type PaPayerFollowUp = {
  lastFollowUp: string;
  nextFollowUpDue: string;
  overdue: boolean;
  payerRepresentative: string;
  referenceNumber: string;
  notes: string;
  additionalInformationRequested: boolean;
  additionalInformationDetail: string;
};

export type PaDecisionKind = "None" | "Approved" | "Partial Approval" | "Denied";

export type PaDecision = {
  kind: PaDecisionKind;
  decisionDate: string;
  authorizationNumber: string;
  approvedService: string;
  effectiveDate: string;
  expirationDate: string;
  requestedUnits: number;
  approvedUnits: number;
  payerReference: string;
  denialReasonCategory: string;
  denialExplanation: string;
  appealRecommendedForReview: boolean;
};

export type PaUtilization = {
  authorizedUnits: number;
  usedUnits: number;
  remainingUnits: number;
  lowUnits: boolean;
};

export type PaReauthorization = {
  needed: boolean;
  reason: string;
  historicalAuthorizationNumber: string;
};

export type PaNextAction = NextRequiredAction & {
  lastPayerFollowUp?: string;
};

export type PriorAuthorizationCase = {
  id: string;
  patientId: string;
  service: string;
  queueStatus: PaQueueStatus;
  currentStage: PaStageId;
  blockedStage?: PaStageId;
  priority: ActionPriority;
  owner: string;
  dueDate: string;
  lastUpdatedLabel: string;
  requirement: PaRequirement;
  documents: PaDocumentItem[];
  review: PaReview;
  submission: PaSubmission;
  followUp: PaPayerFollowUp;
  decision: PaDecision;
  utilization: PaUtilization;
  expirationDate: string;
  expirationAlert: ExpirationRisk | "none";
  reauthorization: PaReauthorization;
  submissionBlocked: boolean;
  nextAction: PaNextAction;
};

/** Initial configurable operational rules — not payer policy. */
export const PA_FOLLOW_UP_DAYS = 3;
export const PA_LOW_UNITS_THRESHOLD = 3;
export const PA_EXPIRATION_ALERTS = {
  upcomingDays: 14,
  highDays: 7,
  urgentDays: 3,
} as const;
