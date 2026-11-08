import Link from "next/link";
import { redirect } from "next/navigation";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { VobQueueHeader } from "@/components/vob/vob-queue-header";
import { VobSummaryCards } from "@/components/vob/vob-summary-cards";
import { VobUncoveredPatients } from "@/components/vob/vob-uncovered-patients";
import { VobWorkQueue } from "@/components/vob/vob-work-queue";
import { OrganizationRecordNotice } from "@/components/layout/organization-record-notice";
import { listOrganizationVobQueue } from "@/lib/vob/read";
import {
  filterUncoveredPatients,
  filterVobPolicies,
  parseVobQueueFilters,
  summarizeVobQueue,
  vobFiltersActive,
} from "@/lib/vob/model";

export const dynamic = "force-dynamic";

export default async function VobQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; priority?: string; startError?: string }>;
}) {
  const params = await searchParams;
  const filters = parseVobQueueFilters(params);
  const result = await listOrganizationVobQueue();

  if (result.status === "unauthenticated") {
    redirect("/login");
  }

  const filtered = result.status === "ok" && vobFiltersActive(filters);
  const policies = result.status === "ok" ? filterVobPolicies(result.policies, filters) : [];
  const uncovered =
    result.status === "ok" ? filterUncoveredPatients(result.uncovered, filters.query) : [];
  const summary =
    result.status === "ok" ? summarizeVobQueue(result.policies, result.uncovered) : null;

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <VobQueueHeader query={filters.query} status={filters.status} priority={filters.priority} />
      {params.startError ? (
        <PatientStatusPanel title="Verification could not be started">
          The case was not opened. Check your access and policy status, then try again. If this persists, contact your administrator.
        </PatientStatusPanel>
      ) : null}
      <OrganizationRecordNotice subject="Organization records" />
      {result.status === "restricted" ? (
        <PatientStatusPanel title="Verification of benefits is limited to operational roles">
          Scheduler membership does not include the VOB queue. An administrator, manager,
          or VOB/PA specialist in this organization can open these records.
        </PatientStatusPanel>
      ) : null}
      {result.status === "error" || result.status === "no-membership" ? (
        <PatientStatusPanel title="Verification of benefits could not be loaded">
          The organization queue is temporarily unavailable. Refresh the page and try
          again.
        </PatientStatusPanel>
      ) : null}
      {result.status === "ok" ? (
        <p className="text-sm text-slate-600">
          <Link href="/action-queue" className="underline underline-offset-4">
            Action queue
          </Link>{" "}
          lists eligibility exceptions that need staff. This page does not retry a payer or
          record an eligibility decision.
        </p>
      ) : null}
      {result.status === "ok" && summary ? (
        <>
          <VobSummaryCards summary={summary} />
          {result.truncated ? (
            <PatientStatusPanel title="Showing the first 1,000 matching records">
              The queue reached the read limit, so these counts can be incomplete.
            </PatientStatusPanel>
          ) : null}
          <VobWorkQueue
            policies={policies}
            totalPolicies={result.policies.length}
            filtered={filtered}
          />
          <VobUncoveredPatients
            patients={uncovered}
            total={result.uncovered.length}
            query={filters.query}
          />
        </>
      ) : null}
    </div>
  );
}
