import { ReportsHeader } from "@/components/reports/reports-header";
import { ReportsView } from "@/components/reports/reports-view";
import { getReportsSnapshot, parseReportRange } from "@/data/reports";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const { range: rangeParam } = await searchParams;
  const range = parseReportRange(rangeParam);
  const report = getReportsSnapshot(range);

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <ReportsHeader
        range={report.range}
        rangeLabel={report.rangeLabel}
        lastUpdatedLabel={report.lastUpdatedLabel}
      />
      <p className="text-sm text-slate-500">
        Fictional development data — no real patient information. Operational workflow
        reporting only.
      </p>
      <ReportsView report={report} />
    </div>
  );
}
