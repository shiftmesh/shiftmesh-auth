import { redirect } from "next/navigation";
import { ExceptionBoardView } from "@/components/exceptions/exception-board";
import { OrganizationRecordNotice } from "@/components/layout/organization-record-notice";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { loadExceptionBoard } from "@/lib/exceptions/read";

export const dynamic = "force-dynamic";

export default async function ActionQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const result = await loadExceptionBoard(new Date().toISOString());
  if (result.status === "unauthenticated") {
    redirect("/login");
  }

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Action queue</h1>
        <p className="max-w-3xl text-[15px] leading-6 text-slate-600">
          Operational exceptions for this organization. Staff see an item only when automation
          cannot safely close it. The queue does not submit a payer request or record an
          authorization.
        </p>
        <form action="/action-queue" className="max-w-md">
          <label className="text-sm font-medium text-slate-700" htmlFor="exception-query">
            Search by case code
          </label>
          <input
            id="exception-query"
            name="q"
            defaultValue={q ?? ""}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </form>
      </header>
      <OrganizationRecordNotice subject="Organization records" />
      {result.status === "restricted" ? (
        <PatientStatusPanel title="The action queue is limited to operational roles">
          Scheduler membership does not include eligibility or prior authorization exceptions.
          An administrator, manager, or VOB/PA specialist in this organization can open this
          queue.
        </PatientStatusPanel>
      ) : null}
      {result.status === "no-membership" ? (
        <PatientStatusPanel title="The action queue could not be loaded">
          This account has no organization membership for these records.
        </PatientStatusPanel>
      ) : null}
      {result.status === "ok" ? <ExceptionBoardView board={result.board} query={q} /> : null}
    </div>
  );
}
