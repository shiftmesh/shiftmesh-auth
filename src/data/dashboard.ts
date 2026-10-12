import { VOB_WORK_QUEUE_HREF } from "@/lib/vob/navigation";
import type {
  DashboardActionItem,
  DashboardActivity,
  DashboardExpiration,
  DashboardMetric,
  DashboardWorkspace,
  PipelineStage,
  StatusCount,
} from "@/types/dashboard";

/**
 * Authorization Command Center view models.
 * Fictional development data only. Never replace with real PHI.
 */

export const dashboardWorkspace: DashboardWorkspace = {
  operatorName: "Jordan Lee",
  operatorRole: "Authorization Operations Lead",
  organization: "Northstar Behavioral (demo)",
  lastUpdatedLabel: "Last updated 4 min ago",
  unreadNotifications: 3,
};

export const dashboardMetrics: DashboardMetric[] = [
  {
    id: "active-patients",
    label: "Active Patients",
    value: "1,248",
    supportingText: "32 added this month",
    tone: "neutral",
  },
  {
    id: "vobs-needing-action",
    label: "VOBs Needing Action",
    value: "18",
    supportingText: "7 urgent",
    tone: "warning",
  },
  {
    id: "pending-authorizations",
    label: "Pending Authorizations",
    value: "27",
    supportingText: "9 awaiting payer response",
    tone: "attention",
  },
  {
    id: "approvals",
    label: "Approvals",
    value: "43",
    supportingText: "This month",
    tone: "positive",
  },
  {
    id: "denials",
    label: "Denials",
    value: "6",
    supportingText: "3 require review",
    tone: "negative",
  },
  {
    id: "expiring-authorizations",
    label: "Expiring Authorizations",
    value: "14",
    supportingText: "Within 14 days",
    tone: "warning",
  },
];

export const dashboardActionQueue: DashboardActionItem[] = [
  {
    id: "aq-michael-reed",
    patientId: "SM-1004",
    priority: "critical",
    patientName: "Michael Reed",
    program: "SUD",
    issue: "Payer follow-up overdue",
    owner: "Taylor Smith",
    dueLabel: "Overdue",
    dueKind: "overdue",
    actionHref: "/prior-authorizations/PA-1004",
  },
  {
    id: "aq-sophia-bennett",
    patientId: "SM-1005",
    priority: "critical",
    patientName: "Sophia Bennett",
    program: "PHP",
    issue: "Authorization denied – review required",
    owner: "Alex Morgan",
    dueLabel: "Today",
    dueKind: "today",
    actionHref: "/prior-authorizations/PA-1005",
  },
  {
    id: "aq-maria-thompson",
    patientId: "SM-1001",
    priority: "urgent",
    patientName: "Maria Thompson",
    program: "TMS",
    issue: "Insurance verification incomplete",
    owner: "Jordan Lee",
    dueLabel: "Today",
    dueKind: "today",
    actionHref: VOB_WORK_QUEUE_HREF,
  },
  {
    id: "aq-aisha-carter",
    patientId: "SM-1003",
    priority: "urgent",
    patientName: "Aisha Carter",
    program: "IOP",
    issue: "Authorization expires in 3 days",
    owner: "Jordan Lee",
    dueLabel: "Oct 9",
    dueKind: "upcoming",
    actionHref: "/prior-authorizations/PA-1003",
  },
  {
    id: "aq-daniel-brooks",
    patientId: "SM-1002",
    priority: "high",
    patientName: "Daniel Brooks",
    program: "Psychiatry",
    issue: "Additional documentation requested",
    owner: "Alex Morgan",
    dueLabel: "Today",
    dueKind: "today",
    actionHref: "/prior-authorizations/PA-1002",
  },
];

export const dashboardPipeline: PipelineStage[] = [
  { id: "vob-required", label: "VOB Required", count: 18 },
  { id: "documentation", label: "Documentation", count: 12 },
  { id: "ready-to-submit", label: "Ready to Submit", count: 8 },
  { id: "submitted", label: "Submitted", count: 27 },
  { id: "payer-review", label: "Payer Review", count: 15 },
  { id: "approved", label: "Approved", count: 43 },
];

export const dashboardExpirations: DashboardExpiration[] = [
  {
    id: "exp-noah-kim",
    patientName: "Noah Kim",
    service: "PHP",
    expirationLabel: "Oct 4, 2026",
    remainingUnits: "0 units",
    risk: "critical",
  },
  {
    id: "exp-aisha-carter",
    patientName: "Aisha Carter",
    service: "IOP",
    expirationLabel: "Oct 9, 2026",
    remainingUnits: "6 units",
    risk: "urgent",
  },
  {
    id: "exp-priya-nair",
    patientName: "Priya Nair",
    service: "SUD",
    expirationLabel: "Oct 12, 2026",
    remainingUnits: "4 units",
    risk: "high",
  },
  {
    id: "exp-james-patel",
    patientName: "James Patel",
    service: "TMS",
    expirationLabel: "Oct 13, 2026",
    remainingUnits: "12 units",
    risk: "high",
  },
  {
    id: "exp-elena-vasquez",
    patientName: "Elena Vasquez",
    service: "Psychiatry",
    expirationLabel: "Oct 20, 2026",
    remainingUnits: "8 units",
    risk: "upcoming",
  },
];

export const dashboardVobStatus: StatusCount[] = [
  { id: "vob-not-started", label: "Not Started", count: 9 },
  { id: "vob-in-progress", label: "In Progress", count: 18 },
  { id: "vob-verified", label: "Verified", count: 41 },
  { id: "vob-unable", label: "Unable to Verify", count: 4 },
];

export const dashboardPaStatus: StatusCount[] = [
  { id: "pa-docs", label: "Documentation Required", count: 12 },
  { id: "pa-ready", label: "Ready for Submission", count: 8 },
  { id: "pa-submitted", label: "Submitted", count: 27 },
  { id: "pa-info", label: "Additional Information Requested", count: 9 },
  { id: "pa-approved", label: "Approved", count: 43 },
  { id: "pa-partial", label: "Partially Approved", count: 5 },
  { id: "pa-denied", label: "Denied", count: 6 },
];

export const dashboardActivity: DashboardActivity[] = [
  {
    id: "act-1",
    kind: "authorization_approved",
    summary: "Authorization approved for Olivia Grant · TMS",
    timestampLabel: "12 min ago",
  },
  {
    id: "act-2",
    kind: "vob_completed",
    summary: "VOB completed for Marcus Hale · Psychiatry",
    timestampLabel: "28 min ago",
  },
  {
    id: "act-3",
    kind: "additional_documentation",
    summary: "Additional documentation requested for Daniel Brooks · Psychiatry",
    timestampLabel: "1 hr ago",
  },
  {
    id: "act-4",
    kind: "nearing_expiration",
    summary: "Authorization nearing expiration for Aisha Carter · IOP",
    timestampLabel: "2 hr ago",
  },
];
