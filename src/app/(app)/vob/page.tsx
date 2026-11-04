import { redirect } from "next/navigation";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { VobQueueHeader } from "@/components/vob/vob-queue-header";
import { VobSummaryCards } from "@/components/vob/vob-summary-cards";
import { VobUncoveredPatients } from "@/components/vob/vob-uncovered-patients";
import { EligibilityExceptionQueue } from "@/components/vob/eligibility-exception-queue";
import { VobWorkQueue } from "@/components/vob/vob-work-queue";
import { listEligibilityExceptions, listOrganizationVobQueue } from "@/lib/vob/read";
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
  const [result, exceptions] = await Promise.all([
    listOrganizationVobQueue(),
    listEligibilityExceptions(),
  ]);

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
      <p className="text-sm text-slate-500">
        Organization records from the signed-in account. Use fictional development records
        only. No real patient information.
      </p>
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
      {exceptions.status === "ok" ? <EligibilityExceptionQueue items={exceptions.items} /> : null}
      {exceptions.status === "error" ? (
        <section
          role="alert"
          aria-label="Eligibility exceptions unavailable"
          className="rounded-xl border border-red-200 bg-white p-6 shadow-sm"
        >
          <h2 className="text-lg font-semibold text-slate-900">
            Eligibility exceptions could not be loaded
          </h2>
          <p className="mt-2 max-w-2xl text-[15px] leading-6 text-slate-600">
            The exception queue is temporarily unavailable. Refresh the page and try
            again. If this persists, contact your administrator.
          </p>
        </section>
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
