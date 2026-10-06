import { MetricCard } from "@/components/dashboard/metric-card";
import { vobRosterMetrics } from "@/data/vob";

export function VobSummaryCards() {
  return (
    <section
      aria-label="VOB workload summary"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6"
    >
      {vobRosterMetrics.map((metric) => (
        <MetricCard key={metric.id} metric={metric} />
      ))}
    </section>
  );
}
