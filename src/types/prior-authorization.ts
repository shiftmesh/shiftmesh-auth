export type PriorAuthorizationStatus =
  | "draft"
  | "submitted"
  | "pending"
  | "approved"
  | "denied"
  | "needs_info";

export type PriorAuthorizationId = string;

/**
 * Prior Authorization workflow record (fictional data only).
 */
export type PriorAuthorization = {
  id: PriorAuthorizationId;
  patientId: string;
  payerName: string;
  serviceDescription: string;
  status: PriorAuthorizationStatus;
};
