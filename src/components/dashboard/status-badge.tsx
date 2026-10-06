import type { ActionPriority, ExpirationRisk, MetricTone } from "@/types/dashboard";

const PRIORITY_LABEL: Record<ActionPriority, string> = {
  critical: "Critical",
  urgent: "Urgent",
  high: "High",
  normal: "Normal",
};

const RISK_LABEL: Record<ExpirationRisk, string> = {
  critical: "Critical",
  urgent: "Urgent",
  high: "High",
  upcoming: "Upcoming",
};

const PRIORITY_CLASS: Record<ActionPriority, string> = {
  critical: "border-red-200 bg-red-50 text-red-900",
  urgent: "border-amber-200 bg-amber-50 text-amber-950",
  high: "border-orange-200 bg-orange-50 text-orange-950",
  normal: "border-slate-200 bg-slate-50 text-slate-700",
};

const RISK_CLASS: Record<ExpirationRisk, string> = {
  critical: "border-red-200 bg-red-50 text-red-900",
  urgent: "border-amber-200 bg-amber-50 text-amber-950",
  high: "border-orange-200 bg-orange-50 text-orange-950",
  upcoming: "border-slate-200 bg-slate-50 text-slate-700",
};

export function priorityLabel(priority: ActionPriority) {
  return PRIORITY_LABEL[priority];
}

export function riskLabel(risk: ExpirationRisk) {
  return RISK_LABEL[risk];
}

export function StatusBadge({
  label,
  variant,
}: {
  label: string;
  variant: ActionPriority | ExpirationRisk;
}) {
  const className =
    variant in PRIORITY_CLASS
      ? PRIORITY_CLASS[variant as ActionPriority]
      : RISK_CLASS[variant as ExpirationRisk];

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${className}`}
    >
      {label}
    </span>
  );
}

export function metricAccentClass(tone: MetricTone) {
  switch (tone) {
    case "warning":
      return "border-l-amber-500";
    case "negative":
      return "border-l-red-600";
    case "positive":
      return "border-l-teal-600";
    case "attention":
      return "border-l-sky-600";
    default:
      return "border-l-slate-300";
  }
}
