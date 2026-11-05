import { dashboardWorkspace } from "@/data/dashboard";
import { getPatientById } from "@/data/patients";
import { priorAuthorizationCases } from "@/data/prior-authorizations";
import { vobRecords } from "@/data/vob";
import { parseOperationalDate } from "@/lib/authorization-display";
import { PA_QUEUE_HREF } from "@/lib/prior-authorization/navigation";
import { vobDestination } from "@/lib/vob/navigation";
import type { ActionPriority, DashboardMetric } from "@/types/dashboard";
import type {
  ActionDueKind,
  ActionQueueFilter,
  ActionQueueScope,
  StaffAction,
} from "@/types/action-queue";

/**
 * DEVELOPMENT DATA ONLY — NO REAL PHI
 *
 * Action Queue rows are derived from existing VOB and Prior Authorization cases.
 * Do not treat this list as a separate fictional census.
 */

const REFERENCE_DATE = new Date("2026-10-06T12:00:00");
const PROTOTYPE_OPERATOR = dashboardWorkspace.operatorName;

function dueKindFromLabel(dueDate: string): ActionDueKind {
  if (dueDate === "Overdue") {
    return "overdue";
  }
  if (dueDate === "Today") {
    return "today";
  }
  const parsed = parseOperationalDate(dueDate);
  if (!parsed) {
    return "later";
  }
  const days = Math.round((parsed.getTime() - REFERENCE_DATE.getTime()) / 86_400_000);
  if (days < 0) {
    return "overdue";
  }
  if (days === 0) {
    return "today";
  }
  if (days <= 3) {
    return "upcoming";
  }
  return "later";
}

function isUnassigned(owner: string) {
  return owner.trim() === "" || owner === "Unassigned";
}

function isVobException(record: (typeof vobRecords)[number]) {
  return (
    record.eligibilityStatus === "Inactive" ||
    record.eligibilityStatus === "Unable to Verify" ||
    record.paRequirement === "UNKNOWN" ||
    record.queueStatus === "Needs Review" ||
    record.queueStatus === "Unable to Verify" ||
    record.reviewOutcome === "Needs Review" ||
    record.reviewOutcome === "Blocked"
  );
}

function vobIssue(record: (typeof vobRecords)[number]) {
  if (record.eligibilityStatus === "Inactive") {
    return "Coverage inactive";
  }
  if (record.eligibilityStatus === "Unable to Verify") {
    return "Unable to verify eligibility";
  }
  if (record.paRequirement === "UNKNOWN") {
    return "PA requirement UNKNOWN";
  }
  if (record.queueStatus === "Needs Review") {
    return "Verification needs review";
  }
  return "Verification in progress";
}

function isPaException(record: (typeof priorAuthorizationCases)[number]) {
  if (record.nextAction.summary.toLowerCase().includes("no staff exception required")) {
    return false;
  }
  return (
    record.queueStatus === "Documentation Required" ||
    record.queueStatus === "Ready for Submission" ||
    record.queueStatus === "Payer Review" ||
    record.queueStatus === "Additional Information Requested" ||
    record.queueStatus === "Partial Approval" ||
    record.queueStatus === "Denied" ||
    record.queueStatus === "Expiring Soon" ||
    record.queueStatus === "Expired" ||
    record.queueStatus === "Reauthorization Needed" ||
    record.followUp.overdue ||
    record.followUp.additionalInformationRequested ||
    record.utilization.lowUnits ||
    record.reauthorization.needed ||
    record.submissionBlocked
  );
}

function paIssue(record: (typeof priorAuthorizationCases)[number]) {
  if (record.queueStatus === "Reauthorization Needed" || record.queueStatus === "Expired") {
    return record.queueStatus;
  }
  if (record.utilization.lowUnits && record.queueStatus === "Approved") {
    return "Low units remaining";
  }
  if (record.followUp.overdue) {
    return "Payer follow-up overdue";
  }
  return record.queueStatus;
}

function priorityRank(priority: ActionPriority) {
  switch (priority) {
    case "critical":
      return 0;
    case "urgent":
      return 1;
    case "high":
      return 2;
    default:
      return 3;
  }
}

function dueRank(kind: ActionDueKind) {
  switch (kind) {
    case "overdue":
      return 0;
    case "today":
      return 1;
    case "upcoming":
      return 2;
    default:
      return 3;
  }
}

function sortActions(actions: StaffAction[]) {
  return [...actions].sort((a, b) => {
    const byPriority = priorityRank(a.priority) - priorityRank(b.priority);
    if (byPriority !== 0) {
      return byPriority;
    }
    const byDue = dueRank(a.dueKind) - dueRank(b.dueKind);
    if (byDue !== 0) {
      return byDue;
    }
    return a.patientName.localeCompare(b.patientName);
  });
}

function vobActions(): StaffAction[] {
  const rows: StaffAction[] = [];
  for (const record of vobRecords) {
    if (!isVobException(record)) {
      continue;
    }
    const patient = getPatientById(record.patientId);
    if (!patient) {
      continue;
    }
    rows.push({
      id: `vob-${record.patientId}`,
      source: "VOB",
      patientId: patient.id,
      patientName: patient.displayName,
      program: patient.program,
      payer: patient.insurance.primaryPayer,
      service: record.pa.service,
      issue: vobIssue(record),
      nextAction: record.nextAction.summary,
      owner: record.owner,
      dueDate: record.dueDate,
      dueKind: dueKindFromLabel(record.dueDate),
      priority: record.priority,
      status: record.queueStatus,
      href: vobDestination(null),
    });
  }
  return rows;
}

function paActions(): StaffAction[] {
  const rows: StaffAction[] = [];
  for (const record of priorAuthorizationCases) {
    if (!isPaException(record)) {
      continue;
    }
    const patient = getPatientById(record.patientId);
    if (!patient) {
      continue;
    }
    rows.push({
      id: `pa-${record.id}`,
      source: "Prior Authorization",
      patientId: patient.id,
      patientName: patient.displayName,
      program: patient.program,
      payer: patient.insurance.primaryPayer,
      service: record.service,
      issue: paIssue(record),
      nextAction: record.nextAction.summary,
      owner: record.owner,
      dueDate: record.dueDate,
      dueKind: dueKindFromLabel(record.dueDate),
      priority: record.priority,
      status: record.queueStatus,
      href: PA_QUEUE_HREF,
    });
  }
  return rows;
}

export const staffActions: StaffAction[] = sortActions([...vobActions(), ...paActions()]);

export function actionQueueMetrics(actions: StaffAction[] = staffActions): DashboardMetric[] {
  const count = (predicate: (action: StaffAction) => boolean) =>
    String(actions.filter(predicate).length);

  return [
    {
      id: "aq-critical",
      label: "Critical",
      value: count((action) => action.priority === "critical"),
      supportingText: "Highest-priority exceptions",
      tone: "negative",
    },
    {
      id: "aq-overdue",
      label: "Overdue",
      value: count((action) => action.dueKind === "overdue"),
      supportingText: "Past the due date",
      tone: "warning",
    },
    {
      id: "aq-today",
      label: "Due Today",
      value: count((action) => action.dueKind === "today"),
      supportingText: "Requires attention today",
      tone: "warning",
    },
    {
      id: "aq-vob",
      label: "VOB Actions",
      value: count((action) => action.source === "VOB"),
      supportingText: "Verification exceptions",
      tone: "attention",
    },
    {
      id: "aq-pa",
      label: "Authorization Actions",
      value: count((action) => action.source === "Prior Authorization"),
      supportingText: "Authorization exceptions",
      tone: "attention",
    },
    {
      id: "aq-unassigned",
      label: "Unassigned",
      value: count((action) => isUnassigned(action.owner)),
      supportingText: "No owner on the source case",
      tone: "neutral",
    },
  ];
}

export function actionQueueHref(options?: {
  query?: string;
  filter?: ActionQueueFilter;
  scope?: ActionQueueScope;
}) {
  const params = new URLSearchParams();
  if (options?.query) {
    params.set("q", options.query);
  }
  if (options?.filter && options.filter !== "all") {
    params.set("filter", options.filter);
  }
  if (options?.scope === "mine") {
    params.set("scope", "mine");
  }
  const encoded = params.toString();
  return encoded ? `/action-queue?${encoded}` : "/action-queue";
}

export function parseActionFilter(value?: string): ActionQueueFilter {
  switch (value) {
    case "critical":
    case "overdue":
    case "today":
    case "vob":
    case "authorization":
    case "unassigned":
      return value;
    default:
      return "all";
  }
}

export function parseActionScope(value?: string): ActionQueueScope {
  return value === "mine" ? "mine" : "all";
}

export function listStaffActions(options?: {
  query?: string;
  filter?: ActionQueueFilter;
  scope?: ActionQueueScope;
}) {
  const filter = options?.filter ?? "all";
  const scope = options?.scope ?? "all";
  const normalized = options?.query?.trim().toLowerCase();

  return staffActions.filter((action) => {
    if (scope === "mine" && action.owner !== PROTOTYPE_OPERATOR) {
      return false;
    }
    if (filter === "critical" && action.priority !== "critical") {
      return false;
    }
    if (filter === "overdue" && action.dueKind !== "overdue") {
      return false;
    }
    if (filter === "today" && action.dueKind !== "today") {
      return false;
    }
    if (filter === "vob" && action.source !== "VOB") {
      return false;
    }
    if (filter === "authorization" && action.source !== "Prior Authorization") {
      return false;
    }
    if (filter === "unassigned" && !isUnassigned(action.owner)) {
      return false;
    }
    if (!normalized) {
      return true;
    }
    const haystack = [
      action.patientName,
      action.patientId,
      action.payer,
      action.service,
      action.program,
      action.owner,
      action.issue,
      action.nextAction,
      action.status,
      action.source,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalized);
  });
}
