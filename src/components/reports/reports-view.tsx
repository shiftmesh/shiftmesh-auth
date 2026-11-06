import Link from "next/link";
import { MetricCard } from "@/components/dashboard/metric-card";
import { StatusBadge, priorityLabel } from "@/components/dashboard/status-badge";
import { BarList } from "@/components/reports/bar-list";
import { ReportSection } from "@/components/reports/report-section";
import { REPORT_FOLLOW_UP_RULE } from "@/data/reports";
import { caseLinkLabel } from "@/lib/vob/navigation";
import type { ReportsSnapshot } from "@/types/reports";

export function ReportsView({ report }: { report: ReportsSnapshot }) {
  const maxPriority = Math.max(...report.priorityBreakdown.map((item) => item.count), 1);

  return (
    <div className="flex flex-col gap-8">
      <section aria-label="Executive KPI summary">
        <h2 className="mb-4 text-lg font-semibold text-slate-900">Executive summary</h2>
        <p className="mb-4 text-sm text-slate-600">{report.censusNote}</p>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {report.kpis.map((metric) => (
            <MetricCard key={metric.id} metric={metric} />
          ))}
        </div>
      </section>

      <ReportSection
        title="VOB performance"
        description="Status distribution uses the VOB queue census. UNKNOWN is never treated as NO."
        href="/vob"
        linkLabel="View VOB Queue"
      >
        <div className="grid gap-8 lg:grid-cols-2">
          <BarList items={report.vobDistribution} />
          <BarList items={report.vobIndicators} />
        </div>
      </ReportSection>

      <ReportSection
        title="Authorization pipeline"
        description="Census pipeline counts. Longer bars indicate operational bottlenecks, not payer quality."
        href="/prior-authorizations"
        linkLabel="View Prior Authorizations"
      >
        <BarList items={report.paPipeline} />
      </ReportSection>

      <ReportSection
        title="Authorization outcomes"
        description="Outcome reporting describes historical authorization decisions only. Demo operational data — not approval probability, predicted approval, or medical necessity."
      >
        <dl className="grid gap-4 sm:grid-cols-3">
          {report.outcomes.map((outcome) => (
            <div key={outcome.label} className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-4">
              <dt className="text-xs tracking-wide text-slate-500 uppercase">{outcome.label}</dt>
              <dd className="mt-2 text-3xl font-semibold tabular-nums text-slate-900">
                {outcome.count}
              </dd>
              <dd className="mt-1 text-sm text-slate-600">
                {outcome.percentLabel} of {report.outcomeTotal} census outcomes
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm text-slate-500">
          Percentages are calculated from the census outcome totals (
          {report.outcomes.map((outcome) => outcome.count).join(" / ")}
          ), not from the small representative case list.
        </p>
      </ReportSection>

      <ReportSection
        title="Operational exceptions"
        description="Counts match the Action Queue derived from VOB and PA sample cases."
        href="/action-queue"
        linkLabel="View Action Queue"
      >
        <BarList items={report.exceptionCards} />
        <h3 className="mt-6 text-sm font-semibold text-slate-900">Priority breakdown</h3>
        <ul className="mt-3 space-y-2">
          {report.priorityBreakdown.map((item) => (
            <li key={item.priority} className="flex items-center gap-3">
              <StatusBadge label={priorityLabel(item.priority)} variant={item.priority} />
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-[#0c2340]"
                  style={{ width: `${Math.max(4, Math.round((item.count / maxPriority) * 100))}%` }}
                />
              </div>
              <span className="w-6 text-right text-sm font-semibold tabular-nums text-slate-900">
                {item.count}
              </span>
            </li>
          ))}
        </ul>
      </ReportSection>

      <ReportSection
        title="Payer follow-up"
        description={REPORT_FOLLOW_UP_RULE}
      >
        <BarList items={report.followUp} />
      </ReportSection>

      <ReportSection
        title="Utilization and expiration risk"
        description="Operational alerts: 14 days upcoming · 7 days high · 3 days urgent · expired critical. These are operational alerts, not clinical decisions."
        href="/prior-authorizations"
        linkLabel="View Prior Authorizations"
      >
        <BarList items={report.utilization} />
        <h3 className="mt-6 text-sm font-semibold text-slate-900">Highest-risk sample cases</h3>
        <ul className="mt-3 divide-y divide-slate-100">
          {report.riskCases.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-medium text-slate-900">{item.patientName}</p>
                <p className="text-sm text-slate-600">
                  {item.issue} · {item.alert}
                </p>
              </div>
              <Link
                href={item.href}
                className="text-sm font-medium text-[#0c2340] underline-offset-2 hover:underline"
              >
                {caseLinkLabel(item.href, "Open Case")}
              </Link>
            </li>
          ))}
        </ul>
      </ReportSection>

      <ReportSection
        title="Workload by owner"
        description="Workload visibility from the Action Queue. This is not employee evaluation, ranking, or performance scoring."
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] border-collapse text-left text-[15px]">
            <caption className="sr-only">Actionable workload by fictional owner</caption>
            <thead>
              <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
                <th className="py-2 pr-3 font-medium">Owner</th>
                <th className="py-2 pr-3 font-medium">Total Actions</th>
                <th className="py-2 pr-3 font-medium">Critical</th>
                <th className="py-2 pr-3 font-medium">Overdue</th>
                <th className="py-2 pr-3 font-medium">Due Today</th>
                <th className="py-2 pr-3 font-medium">VOB</th>
                <th className="py-2 font-medium">Authorization</th>
              </tr>
            </thead>
            <tbody>
              {report.ownerWorkload.map((row) => (
                <tr key={row.owner} className="border-b border-slate-100 last:border-0">
                  <td className="py-3 pr-3 font-medium text-slate-900">{row.owner}</td>
                  <td className="py-3 pr-3 tabular-nums">{row.total}</td>
                  <td className="py-3 pr-3 tabular-nums">{row.critical}</td>
                  <td className="py-3 pr-3 tabular-nums">{row.overdue}</td>
                  <td className="py-3 pr-3 tabular-nums">{row.today}</td>
                  <td className="py-3 pr-3 tabular-nums">{row.vob}</td>
                  <td className="py-3 tabular-nums">{row.authorization}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ReportSection>

      <ReportSection
        title="Payer and service operations"
        description="Actionable work concentration from the Action Queue sample. This does not rank payers or services as good or bad."
      >
        <div className="grid gap-8 lg:grid-cols-2">
          <div>
            <h3 className="mb-3 text-sm font-semibold text-slate-900">By payer</h3>
            <BarList
              items={report.byPayer.map((item) => ({
                id: item.label,
                label: item.label,
                count: item.count,
                source: "sample",
              }))}
            />
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold text-slate-900">By service / program</h3>
            <BarList
              items={report.byService.map((item) => ({
                id: item.label,
                label: item.label,
                count: item.count,
                source: "sample",
              }))}
            />
          </div>
        </div>
      </ReportSection>

      <ReportSection
        title="Attention required"
        description="Highest-risk subset from the Action Queue. Verification rows open the VOB queue. Authorization rows open that case."
        href="/action-queue"
        linkLabel="View Action Queue"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] border-collapse text-left text-[15px]">
            <caption className="sr-only">Highest-priority operational exceptions</caption>
            <thead>
              <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
                <th className="py-2 pr-3 font-medium">Priority</th>
                <th className="py-2 pr-3 font-medium">Patient</th>
                <th className="py-2 pr-3 font-medium">Issue</th>
                <th className="py-2 pr-3 font-medium">Owner</th>
                <th className="py-2 pr-3 font-medium">Due</th>
                <th className="py-2 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {report.attention.map((action) => (
                <tr key={action.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-3 pr-3">
                    <StatusBadge
                      label={priorityLabel(action.priority)}
                      variant={action.priority}
                    />
                  </td>
                  <td className="py-3 pr-3">
                    <Link
                      href={`/patients/${action.patientId}`}
                      className="font-medium text-[#0c2340] underline-offset-2 hover:underline"
                    >
                      {action.patientName}
                    </Link>
                  </td>
                  <td className="py-3 pr-3 text-slate-800">{action.issue}</td>
                  <td className="py-3 pr-3 text-slate-700">{action.owner}</td>
                  <td
                    className={`py-3 pr-3 ${action.dueKind === "overdue" ? "font-semibold text-red-800" : "text-slate-800"}`}
                  >
                    {action.dueDate}
                  </td>
                  <td className="py-3">
                    <Link
                      href={action.href}
                      className="text-sm font-medium text-[#0c2340] underline-offset-2 hover:underline"
                    >
                      {caseLinkLabel(action.href, "Open Case")}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ReportSection>
    </div>
  );
}
