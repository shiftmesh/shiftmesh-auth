import { actionQueueMetrics, staffActions } from "@/data/action-queue";
import {
  dashboardMetrics,
  dashboardPaStatus,
  dashboardWorkspace,
} from "@/data/dashboard";
import { getPatientById } from "@/data/patients";
import { paRosterMetrics, priorAuthorizationCases } from "@/data/prior-authorizations";
import { vobRecords, vobRosterMetrics } from "@/data/vob";
import { PA_QUEUE_HREF } from "@/lib/prior-authorization/navigation";
import { PA_FOLLOW_UP_DAYS } from "@/types/prior-authorization";
import type { ActionPriority } from "@/types/dashboard";
import type { ReportDateRange, ReportsSnapshot } from "@/types/reports";

/**
 * Reports view model.
 * DEVELOPMENT DATA ONLY — NO REAL PHI.
 *
 * Census metrics come from Command Center / queue KPI cards.
 * Sample indicators are counted from the representative VOB/PA/Action records.
 * Do not compute census totals from the small sample lists.
 */

const RANGE_LABEL: Record<ReportDateRange, string> = {
  "7d": "Last 7 Days",
  "30d": "Last 30 Days",
  month: "This Month",
  custom: "Custom",
};

function metricValue(metrics: { id: string; value: string }[], id: string) {
  return metrics.find((metric) => metric.id === id)?.value ?? "0";
}

function statusCount(
  items: { id: string; count: number }[],
  id: string,
  fallback: number,
) {
  return items.find((item) => item.id === id)?.count ?? fallback;
}

function parseCount(value: string) {
  return Number(value.replace(/,/g, "")) || 0;
}

export function parseReportRange(value?: string): ReportDateRange {
  if (value === "7d" || value === "30d" || value === "custom") {
    return value;
  }
  return "month";
}

export function getReportsSnapshot(range: ReportDateRange = "month"): ReportsSnapshot {
  const aq = actionQueueMetrics();
  const approved = parseCount(metricValue(dashboardMetrics, "approvals"));
  const denied = parseCount(metricValue(dashboardMetrics, "denials"));
  const partial = statusCount(dashboardPaStatus, "pa-partial", 5);
  const outcomeTotal = approved + partial + denied;

  const vobUnknown = vobRecords.filter((record) => record.paRequirement === "UNKNOWN").length;
  const vobInactive = vobRecords.filter((record) => record.eligibilityStatus === "Inactive").length;
  const vobUnableSample = vobRecords.filter(
    (record) => record.eligibilityStatus === "Unable to Verify",
  ).length;

  const pendingReview = priorAuthorizationCases.filter(
    (record) => record.queueStatus === "Payer Review" || record.queueStatus === "Submitted",
  ).length;
  const followUpOverdue = priorAuthorizationCases.filter((record) => record.followUp.overdue).length;
  const additionalInfoSample = priorAuthorizationCases.filter(
    (record) => record.followUp.additionalInformationRequested,
  ).length;
  const followUpDue = priorAuthorizationCases.filter(
    (record) =>
      record.submission.submitted &&
      record.decision.kind === "None" &&
      !record.followUp.additionalInformationRequested,
  ).length;

  const lowUnits = priorAuthorizationCases.filter((record) => record.utilization.lowUnits).length;
  const exp14 = priorAuthorizationCases.filter(
    (record) =>
      record.expirationAlert === "upcoming" ||
      record.expirationAlert === "high" ||
      record.expirationAlert === "urgent" ||
      record.expirationAlert === "critical",
  ).length;
  const exp7 = priorAuthorizationCases.filter(
    (record) => record.expirationAlert === "high" || record.expirationAlert === "urgent",
  ).length;
  const exp3 = priorAuthorizationCases.filter((record) => record.expirationAlert === "urgent").length;
  const expired = priorAuthorizationCases.filter((record) => record.expirationAlert === "critical").length;
  const reauth = priorAuthorizationCases.filter((record) => record.reauthorization.needed).length;

  const owners = ["Jordan Lee", "Taylor Smith", "Alex Morgan"];
  const ownerWorkload = owners.map((owner) => {
    const rows = staffActions.filter((action) => action.owner === owner);
    return {
      owner,
      total: rows.length,
      critical: rows.filter((action) => action.priority === "critical").length,
      overdue: rows.filter((action) => action.dueKind === "overdue").length,
      today: rows.filter((action) => action.dueKind === "today").length,
      vob: rows.filter((action) => action.source === "VOB").length,
      authorization: rows.filter((action) => action.source === "Prior Authorization").length,
    };
  });

  const payerMap = new Map<string, number>();
  const serviceMap = new Map<string, number>();
  for (const action of staffActions) {
    payerMap.set(action.payer, (payerMap.get(action.payer) ?? 0) + 1);
    serviceMap.set(action.program, (serviceMap.get(action.program) ?? 0) + 1);
  }

  const riskCases = priorAuthorizationCases
    .filter(
      (record) =>
        record.reauthorization.needed ||
        record.utilization.lowUnits ||
        record.expirationAlert === "urgent" ||
        record.expirationAlert === "critical",
    )
    .map((record) => ({
      id: record.id,
      patientName: getPatientById(record.patientId)?.displayName ?? record.patientId,
      issue: record.reauthorization.needed
        ? record.queueStatus === "Reauthorization Needed"
          ? "Reauthorization needed"
          : record.utilization.lowUnits
            ? "Low units remaining"
            : "Expiring soon"
        : "Utilization / expiration risk",
      href: PA_QUEUE_HREF,
      alert:
        record.expirationAlert === "critical"
          ? "Critical"
          : record.expirationAlert === "urgent"
            ? "Urgent"
            : record.utilization.lowUnits
              ? "High"
              : "Upcoming",
    }));

  const priorityOrder: ActionPriority[] = ["critical", "urgent", "high", "normal"];

  return {
    range,
    rangeLabel: RANGE_LABEL[range],
    lastUpdatedLabel: dashboardWorkspace.lastUpdatedLabel,
    censusNote:
      "Headline census metrics match the Command Center. Detailed lists are representative sample cases, not the full 1,248-patient census.",
    kpis: [
      {
        id: "active-patients",
        label: "Active Patients",
        value: metricValue(dashboardMetrics, "active-patients"),
        supportingText: "Organization census (demo)",
        tone: "neutral",
      },
      {
        id: "vob-action",
        label: "VOB Needing Action",
        value: metricValue(dashboardMetrics, "vobs-needing-action"),
        supportingText: "Command Center census",
        tone: "warning",
      },
      {
        id: "pending-auth",
        label: "Pending Authorizations",
        value: metricValue(dashboardMetrics, "pending-authorizations"),
        supportingText: "Command Center census",
        tone: "attention",
      },
      {
        id: "approved",
        label: "Approved",
        value: metricValue(dashboardMetrics, "approvals"),
        supportingText: "This month census",
        tone: "positive",
      },
      {
        id: "denied",
        label: "Denied",
        value: metricValue(dashboardMetrics, "denials"),
        supportingText: "This month census",
        tone: "negative",
      },
      {
        id: "expiring",
        label: "Expiring Soon",
        value: metricValue(dashboardMetrics, "expiring-authorizations"),
        supportingText: "Within 14 days census",
        tone: "warning",
      },
      {
        id: "critical-actions",
        label: "Critical Actions",
        value: metricValue(aq, "aq-critical"),
        supportingText: "From Action Queue",
        tone: "negative",
      },
      {
        id: "overdue-actions",
        label: "Overdue Actions",
        value: metricValue(aq, "aq-overdue"),
        supportingText: "From Action Queue",
        tone: "warning",
      },
    ],
    vobDistribution: vobRosterMetrics.map((metric) => ({
      id: metric.id,
      label: metric.label,
      count: parseCount(metric.value),
      source: "census",
    })),
    vobIndicators: [
      {
        id: "vob-staff",
        label: "VOB cases requiring staff action",
        count: parseCount(metricValue(dashboardMetrics, "vobs-needing-action")),
        source: "census",
      },
      {
        id: "vob-unable",
        label: "Unable to verify",
        count: parseCount(metricValue(vobRosterMetrics, "vob-unable")),
        source: "census",
      },
      {
        id: "vob-unknown",
        label: "PA requirement UNKNOWN (sample)",
        count: vobUnknown,
        source: "sample",
      },
      {
        id: "vob-inactive",
        label: "Inactive coverage (sample)",
        count: vobInactive,
        source: "sample",
      },
      {
        id: "vob-unable-sample",
        label: "Unable to verify (sample records)",
        count: vobUnableSample,
        source: "sample",
      },
    ],
    paPipeline: [
      {
        id: "pa-docs",
        label: "Documentation Required",
        count: parseCount(metricValue(paRosterMetrics, "pa-docs")),
        source: "census",
      },
      {
        id: "pa-ready",
        label: "Ready to Submit",
        count: parseCount(metricValue(paRosterMetrics, "pa-ready")),
        source: "census",
      },
      {
        id: "pa-submitted",
        label: "Submitted / Pending",
        count: parseCount(metricValue(paRosterMetrics, "pa-submitted")),
        source: "census",
      },
      {
        id: "pa-info",
        label: "Additional Information Requested",
        count: parseCount(metricValue(paRosterMetrics, "pa-info")),
        source: "census",
      },
      {
        id: "pa-approved",
        label: "Approved",
        count: approved,
        source: "census",
      },
      {
        id: "pa-partial",
        label: "Partial Approval",
        count: partial,
        source: "census",
      },
      {
        id: "pa-denied",
        label: "Denied",
        count: denied,
        source: "census",
      },
      {
        id: "pa-expiring",
        label: "Expiring / Reauthorization",
        count: parseCount(metricValue(paRosterMetrics, "pa-expiring")),
        source: "census",
      },
    ],
    outcomes: [
      {
        label: "Approved",
        count: approved,
        percentLabel: `${Math.round((approved / outcomeTotal) * 100)}%`,
      },
      {
        label: "Partial Approval",
        count: partial,
        percentLabel: `${Math.round((partial / outcomeTotal) * 100)}%`,
      },
      {
        label: "Denied",
        count: denied,
        percentLabel: `${Math.round((denied / outcomeTotal) * 100)}%`,
      },
    ],
    outcomeTotal,
    exceptionCards: aq.map((metric) => ({
      id: metric.id,
      label: metric.label,
      count: parseCount(metric.value),
      source: "sample",
    })),
    priorityBreakdown: priorityOrder.map((priority) => ({
      priority,
      count: staffActions.filter((action) => action.priority === priority).length,
    })),
    followUp: [
      {
        id: "fu-pending",
        label: "Pending payer review (census submitted)",
        count: parseCount(metricValue(paRosterMetrics, "pa-submitted")),
        source: "census",
      },
      {
        id: "fu-overdue",
        label: "Follow-up overdue (sample)",
        count: followUpOverdue,
        source: "sample",
      },
      {
        id: "fu-info",
        label: "Additional information requested (census)",
        count: parseCount(metricValue(paRosterMetrics, "pa-info")),
        source: "census",
      },
      {
        id: "fu-info-sample",
        label: "Additional information requested (sample)",
        count: additionalInfoSample,
        source: "sample",
      },
      {
        id: "fu-due",
        label: "Cases due for follow-up (sample)",
        count: followUpDue,
        source: "sample",
      },
      {
        id: "fu-pending-sample",
        label: "Pending payer review (sample)",
        count: pendingReview,
        source: "sample",
      },
    ],
    utilization: [
      { id: "low-units", label: "Low Units (sample)", count: lowUnits, source: "sample" },
      {
        id: "exp-14",
        label: "Expiring within 14 days (census)",
        count: parseCount(metricValue(dashboardMetrics, "expiring-authorizations")),
        source: "census",
      },
      {
        id: "exp-14-sample",
        label: "Expiring / expired in sample",
        count: exp14,
        source: "sample",
      },
      { id: "exp-7", label: "Expiring within 7 days (sample)", count: exp7, source: "sample" },
      { id: "exp-3", label: "Expiring within 3 days (sample)", count: exp3, source: "sample" },
      { id: "expired", label: "Expired (sample)", count: expired, source: "sample" },
      { id: "reauth", label: "Reauthorization Needed (sample)", count: reauth, source: "sample" },
    ],
    riskCases,
    ownerWorkload,
    byPayer: [...payerMap.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    byService: [...serviceMap.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    attention: staffActions
      .filter((action) => action.priority === "critical" || action.dueKind === "overdue")
      .slice(0, 7),
  };
}

export const REPORT_FOLLOW_UP_RULE = `Initial configurable operational follow-up rule: ${PA_FOLLOW_UP_DAYS} days after submission. This is not a payer rule.`;
