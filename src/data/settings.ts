import { dashboardWorkspace } from "@/data/dashboard";
import {
  PA_EXPIRATION_ALERTS,
  PA_FOLLOW_UP_DAYS,
  PA_LOW_UNITS_THRESHOLD,
} from "@/types/prior-authorization";
import type {
  PrototypeSettingsDraft,
  SettingsSectionId,
} from "@/types/settings";

/**
 * Fictional prototype configuration for the Settings screen.
 * Do not treat these values as saved organization policy.
 * Operational VOB and prior authorization rules stay in their own modules.
 */

export const SETTINGS_SECTIONS: { id: SettingsSectionId; label: string }[] = [
  { id: "organization", label: "Organization" },
  { id: "vob-rules", label: "VOB Rules" },
  { id: "prior-authorization-rules", label: "Prior Authorization Rules" },
  { id: "notifications", label: "Notifications" },
  { id: "users-roles", label: "Users & Roles" },
  { id: "security-compliance", label: "Security & Compliance" },
  { id: "integrations", label: "Integrations" },
];

export const TIME_ZONE_OPTIONS = [
  { value: "America/New_York", label: "Eastern Time (America/New_York)" },
  { value: "America/Chicago", label: "Central Time (America/Chicago)" },
  { value: "America/Denver", label: "Mountain Time (America/Denver)" },
  { value: "America/Phoenix", label: "Arizona (America/Phoenix)" },
  { value: "America/Los_Angeles", label: "Pacific Time (America/Los_Angeles)" },
  { value: "Pacific/Honolulu", label: "Hawaii (Pacific/Honolulu)" },
] as const;

/** Fictional staff already used on demo cases. */
export const OWNER_OPTIONS = ["Jordan Lee", "Taylor Smith", "Alex Morgan"] as const;

export const VOB_FOLLOW_UP_OPTIONS = [
  "4 hours",
  "1 business day",
  "2 business days",
  "3 business days",
] as const;

export const UNABLE_TO_VERIFY_OPTIONS = [
  "2 hours",
  "4 hours",
  "Same business day",
  "Next business day",
] as const;

export const PROTOTYPE_SETTINGS_DEFAULTS: PrototypeSettingsDraft = {
  organizationName: dashboardWorkspace.organization,
  displayName: "Northstar Behavioral",
  timeZone: "America/Chicago",
  defaultOwner: dashboardWorkspace.operatorName,
  vobFollowUpInterval: "1 business day",
  unableToVerifyEscalation: "Same business day",
  requireHumanReviewWhenUnknown: true,
  inactiveCoverageBlocksWorkflow: true,
  payerFollowUpDays: PA_FOLLOW_UP_DAYS,
  lowUnitThreshold: PA_LOW_UNITS_THRESHOLD,
  upcomingDays: PA_EXPIRATION_ALERTS.upcomingDays,
  highDays: PA_EXPIRATION_ALERTS.highDays,
  urgentDays: PA_EXPIRATION_ALERTS.urgentDays,
  requireDocumentationBeforeSubmission: true,
  requireHumanReviewBeforeSubmission: true,
  notifications: {
    inApp: true,
    critical: true,
    overdue: true,
    expiration: true,
    lowUnit: true,
    additionalInformation: true,
    denial: true,
  },
};

export const PROTOTYPE_ROLES = [
  {
    role: "Administrator",
    description:
      "Will manage organization settings, users, notification preferences, and integration placeholders, and will see every operational queue.",
  },
  {
    role: "Manager",
    description:
      "Will assign work, review queue health, and read operational reports. Will not change security controls.",
  },
  {
    role: "VOB/PA Specialist",
    description:
      "Will verify benefits, complete documentation, prepare submissions, and follow up with payers. Will not change organization rules.",
  },
  {
    role: "Scheduler",
    description:
      "Will view coverage and authorization status needed to schedule care. Will not submit authorizations or edit rules.",
  },
] as const;

export const SECURITY_CONTROLS = [
  {
    title: "Multi-factor authentication",
    status: "Required before production",
    detail:
      "Planned. Sign-in and MFA are not implemented. This prototype has no login.",
  },
  {
    title: "Role-based access control",
    status: "Planned",
    detail:
      "The roles table describes future access. Permissions are not enforced.",
  },
  {
    title: "Audit trail",
    status: "Planned",
    detail:
      "A production record of who viewed or changed operational data is not implemented.",
  },
  {
    title: "Encryption in transit and at rest",
    status: "Production requirement",
    detail:
      "Required before any production use. This prototype does not verify or claim those controls.",
  },
  {
    title: "Session controls",
    status: "Planned",
    detail: "Timeouts, revocation, and device controls are not implemented.",
  },
  {
    title: "PHI safeguards",
    status: "Production requirement",
    detail:
      "This prototype uses fictional demo data only. It is not a system for real protected health information.",
  },
  {
    title: "BAA and vendor review",
    status: "Required before production",
    detail:
      "No business associate agreements or vendor reviews are in place. No vendors are connected.",
  },
] as const;

export const INTEGRATION_PLACEHOLDERS = [
  {
    name: "EHR / PMS",
    detail:
      "Future placeholder for demographics and scheduling context. No API, credentials, or patient import.",
  },
  {
    name: "Eligibility / VOB",
    detail:
      "Future placeholder for eligibility inquiries. Verification in this prototype stays manual and fictional.",
  },
  {
    name: "Payer / Prior Authorization",
    detail:
      "Future placeholder for payer submission and status. Nothing is sent to a payer.",
  },
  {
    name: "AI",
    detail:
      "Future placeholder for assistance. No model, prompt, or external AI service is connected.",
  },
] as const;
