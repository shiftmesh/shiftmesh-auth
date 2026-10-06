import { PatientSummaryCards } from "@/components/patients/patient-summary-cards";
import { PatientTable } from "@/components/patients/patient-table";
import { PatientsHeader } from "@/components/patients/patients-header";
import { listPatients } from "@/data/patients";

export default async function PatientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const patients = listPatients(q);

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <PatientsHeader query={q} />
      <p className="text-sm text-slate-500">
        Fictional development data — not real patient information. No real PHI.
      </p>
      <PatientSummaryCards />
      <PatientTable patients={patients} />
    </div>
  );
}
