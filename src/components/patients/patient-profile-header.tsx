import Link from "next/link";
import { formatPatientTimestamp } from "@/lib/patients/format";
import type { OrganizationPatient } from "@/lib/patients/types";

export function PatientProfileHeader({ patient }: { patient: OrganizationPatient }) {
  return (
    <header className="border-b border-slate-200 pb-5">
      <p className="mb-3">
        <Link
          href="/patients"
          className="text-sm font-medium text-[#0c2340] underline-offset-2 hover:underline"
        >
          Back to Patients
        </Link>
      </p>
      <div>
        <h1 className="text-3xl leading-tight font-semibold tracking-tight text-slate-900">
          {patient.displayName}
        </h1>
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
          <div>
            <dt className="text-xs tracking-wide text-slate-500 uppercase">ID</dt>
            <dd className="font-medium text-slate-900">{patient.patientCode}</dd>
          </div>
          <div>
            <dt className="text-xs tracking-wide text-slate-500 uppercase">Program</dt>
            <dd className="font-medium text-slate-900">{patient.program}</dd>
          </div>
          <div>
            <dt className="text-xs tracking-wide text-slate-500 uppercase">Last updated</dt>
            <dd className="font-medium text-slate-900">
              {formatPatientTimestamp(patient.updatedAt)}
            </dd>
          </div>
        </dl>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Organization patient record. Fictional development data only — not real patient
        information.
      </p>
    </header>
  );
}
