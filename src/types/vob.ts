export type VobStatus = "draft" | "in_progress" | "complete" | "needs_review";

export type VobId = string;

/**
 * Verification of Benefits workflow record (fictional data only).
 */
export type Vob = {
  id: VobId;
  patientId: string;
  payerName: string;
  status: VobStatus;
};
