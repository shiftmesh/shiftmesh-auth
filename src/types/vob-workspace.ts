import type { ActionPriority } from "@/types/dashboard";
import type { NextRequiredAction, VobStatus } from "@/types/patient";

/**
 * VOB Workspace operational model.
 * DEVELOPMENT DATA ONLY — NO REAL PHI.
 */

export type EligibilityStatus = "Active" | "Inactive" | "Pending" | "Unable to Verify";

export type PaRequirementAnswer = "YES" | "NO" | "UNKNOWN";

export type ChecklistState = "Complete" | "Missing" | "Needs Review";

export type VobReviewOutcome = "Ready to Complete" | "Needs Review" | "Blocked";

export type VerificationMethod =
  | "Payer Portal"
  | "Phone"
  | "Electronic Eligibility"
  | "Other";

export type ServiceCoverage = "Covered" | "Not Covered" | "Requires Review";

export type NetworkStatus = "In-network" | "Out-of-network" | "Unknown";

export type QueueVobStatus = VobStatus | "Needs Review";

export type VobStageId = 1 | 2 | 3 | 4 | 5 | 6;

export const VOB_STAGES: { id: VobStageId; label: string }[] = [
  { id: 1, label: "Patient & Insurance" },
  { id: 2, label: "Eligibility" },
  { id: 3, label: "Benefits" },
  { id: 4, label: "Authorization Requirement" },
  { id: 5, label: "Verification Evidence" },
  { id: 6, label: "Review & Complete" },
];

export type VobChecklistItem = {
  id: string;
  label: string;
  status: ChecklistState;
};

export type VobWorkspaceRecord = {
  patientId: string;
  currentStage: VobStageId;
  queueStatus: QueueVobStatus;
  eligibilityStatus: EligibilityStatus;
  paRequirement: PaRequirementAnswer;
  priority: ActionPriority;
  owner: string;
  dueDate: string;
  lastUpdatedLabel: string;
  eligibility: {
    effectiveDate: string;
    terminationDate: string;
    coverageStatus: string;
    verificationDate: string;
    verificationMethod: VerificationMethod;
    verificationSource: string;
    referenceNumber: string;
  };
  benefits: {
    behavioralHealthCoverage: string;
    inNetworkStatus: NetworkStatus;
    copay: string;
    coinsurance: string;
    deductible: string;
    deductibleMet: string;
    deductibleRemaining: string;
    oopMaximum: string;
    oopMet: string;
    oopRemaining: string;
    service: string;
    serviceCoverage: ServiceCoverage;
  };
  pa: {
    service: string;
    payer: string;
    requirementSource: string;
    referenceNumber: string;
    verifiedDate: string;
  };
  evidence: {
    method: VerificationMethod;
    verifiedBy: string;
    verificationDate: string;
    payerRepresentative: string;
    referenceNumber: string;
    sourceNotes: string;
  };
  checklist: VobChecklistItem[];
  reviewOutcome: VobReviewOutcome;
  nextAction: NextRequiredAction;
};
