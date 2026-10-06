import { ActionQueue } from "@/components/dashboard/action-queue";
import { AuthorizationPipeline } from "@/components/dashboard/authorization-pipeline";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { ExpirationTable } from "@/components/dashboard/expiration-table";
import { MetricGrid } from "@/components/dashboard/metric-card";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { StatusOverview } from "@/components/dashboard/status-overview";
import {
  dashboardActionQueue,
  dashboardActivity,
  dashboardExpirations,
  dashboardMetrics,
  dashboardPaStatus,
  dashboardPipeline,
  dashboardVobStatus,
} from "@/data/dashboard";

export function CommandCenter() {
  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <DashboardHeader />
      <p className="text-sm text-slate-500">
        Staff work the exceptions. The system monitors the population. Prototype
        data is fictional and contains no real PHI.
      </p>
      <MetricGrid metrics={dashboardMetrics} />
      <ActionQueue items={dashboardActionQueue} />
      <AuthorizationPipeline stages={dashboardPipeline} />
      <div className="grid gap-8 2xl:grid-cols-2">
        <ExpirationTable items={dashboardExpirations} />
        <StatusOverview vobStatus={dashboardVobStatus} paStatus={dashboardPaStatus} />
      </div>
      <RecentActivity items={dashboardActivity} />
    </div>
  );
}
