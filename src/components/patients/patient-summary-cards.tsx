import { MetricCard } from "@/components/dashboard/metric-card";

export function PatientSummaryCards({ totalPatients }: { totalPatients: number }) {
  return (
    <section
      aria-label="Patient roster summary"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <MetricCard
        metric={{
          id: "total-patients",
          label: "Total Patients",
          value: totalPatients.toLocaleString("en-US"),
          supportingText: "Records in this organization",
          tone: "neutral",
        }}
      />
    </section>
  );
}
