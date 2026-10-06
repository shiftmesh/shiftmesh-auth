import Link from "next/link";
import {
  OperationalBadge,
  authorizationBadgeTone,
  vobBadgeTone,
} from "@/components/patients/operational-badge";
import type { OperationalPatient } from "@/types/patient";

export function PatientProfileHeader({ patient }: { patient: OperationalPatient }) {
  return (
    <header className="border-b border-slate-200 pb-6">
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
          <p className="mt-2 text-[15px] text-slate-600">
            {patient.id} · {patient.program} · {patient.insurance.primaryPayer}
          </p>
        </div>
        <dl className="flex flex-wrap gap-3">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <dt className="text-xs tracking-wide text-slate-500 uppercase">
              VOB status
            </dt>
            <dd className="mt-1">
              <OperationalBadge
                label={patient.vobStatus}
                tone={vobBadgeTone(patient.vobStatus)}
              />
            </dd>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <dt className="text-xs tracking-wide text-slate-500 uppercase">
              Authorization status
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
      <p className="mt-4 text-xs text-slate-500">
        Fictional development data — not real patient information.
      </p>
    </header>
  );
}
