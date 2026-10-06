import { metricAccentClass } from "@/components/dashboard/status-badge";
import type { DashboardMetric } from "@/types/dashboard";

export function MetricCard({ metric }: { metric: DashboardMetric }) {
  return (
    <article
      className={`rounded-xl border border-slate-200 border-l-4 bg-white px-5 py-5 shadow-sm ${metricAccentClass(metric.tone)}`}
    >
      <h2 className="text-xs font-medium tracking-wide text-slate-500 uppercase">
        {metric.label}
      </h2>
      <p className="mt-3 text-4xl leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
        {metric.value}
      </p>
      <p className="mt-2.5 text-sm text-slate-500">{metric.supportingText}</p>
    </article>
  );
}

export function MetricGrid({ metrics }: { metrics: DashboardMetric[] }) {
  return (
    <section
      aria-label="Key operational metrics"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6"
    >
      {metrics.map((metric) => (
        <MetricCard key={metric.id} metric={metric} />
      ))}
    </section>
  );
}
