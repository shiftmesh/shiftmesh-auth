export type MetricTone = "neutral" | "attention" | "warning" | "positive" | "negative";

export type DashboardMetric = {
  id: string;
  label: string;
  value: string;
  supportingText: string;
  tone: MetricTone;
};

export type ActionPriority = "critical" | "urgent" | "high" | "normal";

export type DashboardActionItem = {
  id: string;
  patientId: string;
  priority: ActionPriority;
  patientName: string;
  program: string;
  issue: string;
  owner: string;
  dueLabel: string;
  dueKind: "overdue" | "today" | "upcoming";
  actionHref?: string;
};

export type PipelineStage = {
  id: string;
  label: string;
  count: number;
};

export type ExpirationRisk = "upcoming" | "high" | "urgent" | "critical";

export type DashboardExpiration = {
  id: string;
  patientName: string;
  service: string;
  expirationLabel: string;
  remainingUnits: string;
  risk: ExpirationRisk;
};

export type StatusCount = {
  id: string;
  label: string;
  count: number;
};

export type ActivityKind =
  | "authorization_approved"
  | "vob_completed"
  | "additional_documentation"
  | "nearing_expiration";

export type DashboardActivity = {
  id: string;
  kind: ActivityKind;
  summary: string;
  timestampLabel: string;
};

export type DashboardWorkspace = {
  operatorName: string;
  operatorRole: string;
  organization: string;
  lastUpdatedLabel: string;
  unreadNotifications: number;
};
