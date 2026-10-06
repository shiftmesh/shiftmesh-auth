/**
 * Prototype configuration shapes for the Settings screen.
 * These values are not persisted and do not drive operational workflows.
 */

export type NotificationPreferenceKey =
  | "inApp"
  | "critical"
  | "overdue"
  | "expiration"
  | "lowUnit"
  | "additionalInformation"
  | "denial";

export type NotificationPreferences = Record<NotificationPreferenceKey, boolean>;

export type PrototypeSettingsDraft = {
  organizationName: string;
  displayName: string;
  timeZone: string;
  defaultOwner: string;
  vobFollowUpInterval: string;
  unableToVerifyEscalation: string;
  requireHumanReviewWhenUnknown: boolean;
  inactiveCoverageBlocksWorkflow: boolean;
  payerFollowUpDays: number;
  lowUnitThreshold: number;
  upcomingDays: number;
  highDays: number;
  urgentDays: number;
  requireDocumentationBeforeSubmission: boolean;
  requireHumanReviewBeforeSubmission: boolean;
  notifications: NotificationPreferences;
};

export type SettingsSectionId =
  | "organization"
  | "vob-rules"
  | "prior-authorization-rules"
  | "notifications"
  | "users-roles"
  | "security-compliance"
  | "integrations";
