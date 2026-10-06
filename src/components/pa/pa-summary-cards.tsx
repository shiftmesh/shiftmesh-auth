import { MetricCard } from "@/components/dashboard/metric-card";
import { paRosterMetrics } from "@/data/prior-authorizations";

export function PaSummaryCards() {
  return (
    <section
      aria-label="Prior authorization workload summary"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
    >
      {paRosterMetrics.map((metric) => (
        <MetricCard key={metric.id} metric={metric} />
      ))}
    </section>
  );
}
