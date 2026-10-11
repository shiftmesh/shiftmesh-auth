import { notFound, redirect } from "next/navigation";
import { PatientCoveragePanel } from "@/components/patients/patient-coverage-panel";
import { PatientProfileHeader } from "@/components/patients/patient-profile-header";
import { PatientRecordPanel } from "@/components/patients/patient-record-panel";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { listCurrentPatientCoverages } from "@/lib/patients/coverage-read";
import { getOrganizationPatientByCode } from "@/lib/patients/read";

export const dynamic = "force-dynamic";

export default async function PatientProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getOrganizationPatientByCode(id);

  if (result.status === "unauthenticated") {
    redirect("/login");
  }

  if (result.status === "not-found") {
    notFound();
  }

  if (result.status === "restricted") {
    return (
      <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
        <PatientStatusPanel title="Patient records are limited to operational roles">
          Scheduler membership does not include patient profiles. An administrator,
          manager, or VOB/PA specialist in this organization can open this record.
        </PatientStatusPanel>
      </div>
    );
  }

  if (result.status === "error" || result.status === "no-membership") {
    return (
      <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
        <PatientStatusPanel title="This patient record could not be loaded">
          The organization record is temporarily unavailable. Refresh the page and try
          again.
        </PatientStatusPanel>
      </div>
    );
  }

  const coverage = await listCurrentPatientCoverages(result.patient.id);
  if (coverage.status === "unauthenticated") {
    redirect("/login");
  }

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
      <PatientProfileHeader patient={result.patient} />
      <PatientRecordPanel patient={result.patient} />
      <PatientCoveragePanel result={coverage} />
    </div>
  );
}
