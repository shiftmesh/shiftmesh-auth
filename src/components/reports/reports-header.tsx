import Link from "next/link";
import type { ReportDateRange } from "@/types/reports";

const RANGES: { id: ReportDateRange; label: string }[] = [
  { id: "7d", label: "Last 7 Days" },
  { id: "30d", label: "Last 30 Days" },
  { id: "month", label: "This Month" },
  { id: "custom", label: "Custom" },
];

export function ReportsHeader({
  range,
  rangeLabel,
  lastUpdatedLabel,
}: {
  range: ReportDateRange;
  rangeLabel: string;
  lastUpdatedLabel: string;
}) {
  return (
    <header className="flex flex-col gap-5 border-b border-slate-200 pb-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-3xl leading-tight font-semibold tracking-tight text-slate-900">
            Reports
          </h1>
          <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
            Operational intelligence across verification, authorization, utilization, and
            reauthorization.
          </p>
          <p className="mt-3 text-sm text-slate-500">
            {lastUpdatedLabel} · Date range: {rangeLabel} (prototype filter)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 shadow-sm"
          >
            Export Report
          </button>
        </div>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-slate-800">Date Range</p>
        <nav aria-label="Report date range" className="flex flex-wrap gap-2">
          {RANGES.map((item) => {
            const selected = item.id === range;
            const href = item.id === "month" ? "/reports" : `/reports?range=${item.id}`;
            return (
              <Link
                key={item.id}
                href={href}
                aria-current={selected ? "page" : undefined}
                className={
                  selected
                    ? "rounded-full bg-[#0c2340] px-3 py-1.5 text-sm font-medium text-white"
                    : "rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                }
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <p className="mt-2 text-xs text-slate-500">
          Date range is a prototype control. Census figures remain the This Month demo
          snapshot until a database is connected.
        </p>
      </div>
    </header>
  );
}
