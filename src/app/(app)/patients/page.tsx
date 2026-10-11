import { redirect } from "next/navigation";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { PatientSummaryCards } from "@/components/patients/patient-summary-cards";
import { PatientTable } from "@/components/patients/patient-table";
import { PatientsHeader } from "@/components/patients/patients-header";
import { listOrganizationPatients } from "@/lib/patients/read";

export const dynamic = "force-dynamic";

export default async function PatientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const result = await listOrganizationPatients(q);

  if (result.status === "unauthenticated") {
    redirect("/login");
  }

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <PatientsHeader query={result.status === "ok" ? result.query : q} />
      <p className="text-sm text-slate-500">
        Organization roster from the signed-in account. Use fictional development records
        only. No real patient information.
      </p>
      {result.status === "restricted" ? (
        <PatientStatusPanel title="Patient records are limited to operational roles">
          Scheduler membership does not include the patient roster. An administrator,
          manager, or VOB/PA specialist in this organization can open these records.
        </PatientStatusPanel>
      ) : null}
      {result.status === "error" || result.status === "no-membership" ? (
        <PatientStatusPanel title="Patient records could not be loaded">
          The organization roster is temporarily unavailable. Refresh the page and try
          again.
        </PatientStatusPanel>
      ) : null}
      {result.status === "ok" ? (
        <>
          <PatientSummaryCards totalPatients={result.total} />
          {result.total === 0 ? (
            <PatientStatusPanel title="No patients in this organization">
              Fictional patient records added for this organization will appear in the
              roster.
            </PatientStatusPanel>
          ) : (
            <>
              {result.truncated ? (
                <PatientStatusPanel title="Showing the first 1,000 matching patients">
                  Search by name, patient code, or program to narrow this roster.
                </PatientStatusPanel>
              ) : null}
              <PatientTable
                patients={result.patients}
                query={result.query}
                matchCount={result.matchCount}
              />
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
