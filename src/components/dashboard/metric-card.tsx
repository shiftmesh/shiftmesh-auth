import { metricAccentClass } from "@/components/dashboard/status-badge";
import type { DashboardMetric } from "@/types/dashboard";

export function MetricCard({ metric }: { metric: DashboardMetric }) {
  return (
    <article
      className={`rounded-xl border border-slate-200 border-l-4 bg-white p-4 shadow-sm ${metricAccentClass(metric.tone)}`}
    >
      <h2 className="text-xs font-medium tracking-wide text-slate-500 uppercase">
        {metric.label}
      </h2>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">
        {metric.value}
      </p>
      <p className="mt-1 text-xs text-slate-600">{metric.supportingText}</p>
    </article>
  );
}

export function MetricGrid({ metrics }: { metrics: DashboardMetric[] }) {
  return (
    <section aria-label="Key operational metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      {metrics.map((metric) => (
        <MetricCard key={metric.id} metric={metric} />
      ))}
    </section>
  );
}
