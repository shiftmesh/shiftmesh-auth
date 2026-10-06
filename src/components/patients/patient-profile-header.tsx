import Link from "next/link";
import {
  OperationalBadge,
  authorizationBadgeTone,
  vobBadgeTone,
} from "@/components/patients/operational-badge";
import type { OperationalPatient } from "@/types/patient";

export function PatientProfileHeader({ patient }: { patient: OperationalPatient }) {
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
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-3xl leading-tight font-semibold tracking-tight text-slate-900">
            {patient.displayName}
          </h1>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
            <div>
              <dt className="text-xs tracking-wide text-slate-500 uppercase">ID</dt>
              <dd className="font-medium text-slate-900">{patient.id}</dd>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-slate-500 uppercase">Program</dt>
              <dd className="font-medium text-slate-900">{patient.program}</dd>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-slate-500 uppercase">Payer</dt>
              <dd className="font-medium text-slate-900">
                {patient.insurance.primaryPayer}
              </dd>
            </div>
          </dl>
        </div>
        <dl className="flex flex-wrap gap-3">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <dt className="text-xs tracking-wide text-slate-500 uppercase">VOB Status</dt>
            <dd className="mt-1">
              <OperationalBadge
                label={patient.vobStatus}
                tone={vobBadgeTone(patient.vobStatus)}
              />
            </dd>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <dt className="text-xs tracking-wide text-slate-500 uppercase">
              Authorization Status
            </dt>
            <dd className="mt-1">
              <OperationalBadge
                label={patient.authorizationStatus}
                tone={authorizationBadgeTone(patient.authorizationStatus)}
              />
            </dd>
          </div>
        </dl>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Fictional development data — not real patient information.
      </p>
    </header>
  );
}
