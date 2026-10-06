import type { ActionPriority } from "@/types/dashboard";
import type { StaffAction } from "@/types/action-queue";

export type ReportDateRange = "7d" | "30d" | "month" | "custom";

export type ReportBarItem = {
  id: string;
  label: string;
  count: number;
  source: "census" | "sample";
};

export type OwnerWorkloadRow = {
  owner: string;
  total: number;
  critical: number;
  overdue: number;
  today: number;
  vob: number;
  authorization: number;
};

export type NamedCount = {
  label: string;
  count: number;
};

export type RiskCaseLink = {
  id: string;
  patientName: string;
  issue: string;
  href: string;
  alert: string;
};

export type ReportsSnapshot = {
  range: ReportDateRange;
  rangeLabel: string;
  lastUpdatedLabel: string;
  censusNote: string;
  kpis: {
    id: string;
    label: string;
    value: string;
    supportingText: string;
    tone: "neutral" | "attention" | "warning" | "positive" | "negative";
  }[];
  vobDistribution: ReportBarItem[];
  vobIndicators: ReportBarItem[];
  paPipeline: ReportBarItem[];
  outcomes: { label: string; count: number; percentLabel: string }[];
  outcomeTotal: number;
  exceptionCards: ReportBarItem[];
  priorityBreakdown: { priority: ActionPriority; count: number }[];
  followUp: ReportBarItem[];
  utilization: ReportBarItem[];
  riskCases: RiskCaseLink[];
  ownerWorkload: OwnerWorkloadRow[];
  byPayer: NamedCount[];
  byService: NamedCount[];
  attention: StaffAction[];
};
