import { MetricCard } from "@/components/dashboard/metric-card";
import { vobSummaryCards, type VobQueueSummary } from "@/lib/vob/model";

export function VobSummaryCards({ summary }: { summary: VobQueueSummary }) {
  const metrics = vobSummaryCards(summary);

  return (
    <section
      aria-label="VOB workload summary"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {metrics.map((metric) => (
        <MetricCard key={metric.id} metric={metric} />
      ))}
    </section>
  );
}
