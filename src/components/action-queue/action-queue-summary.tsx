import { MetricCard } from "@/components/dashboard/metric-card";
import { actionQueueMetrics } from "@/data/action-queue";

export function ActionQueueSummary() {
  return (
    <section
      aria-label="Action queue summary"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6"
    >
      {actionQueueMetrics().map((metric) => (
        <MetricCard key={metric.id} metric={metric} />
      ))}
    </section>
  );
}
