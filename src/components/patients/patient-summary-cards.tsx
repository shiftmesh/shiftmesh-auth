import { MetricCard } from "@/components/dashboard/metric-card";
import { patientRosterMetrics } from "@/data/patients";

export function PatientSummaryCards() {
  return (
    <section
      aria-label="Patient roster summary"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {patientRosterMetrics.map((metric) => (
        <MetricCard key={metric.id} metric={metric} />
      ))}
    </section>
  );
}
