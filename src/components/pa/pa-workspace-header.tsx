import Link from "next/link";
import { OperationalBadge } from "@/components/patients/operational-badge";
import { queueStatusTone } from "@/data/prior-authorizations";
import type { OperationalPatient } from "@/types/patient";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

export function PaWorkspaceHeader({
  patient,
  authorization,
}: {
  patient: OperationalPatient;
  authorization: PriorAuthorizationCase;
}) {
  return (
    <header className="border-b border-slate-200 pb-5">
      <div className="mb-3 flex flex-wrap gap-4 text-sm font-medium">
        <Link
          href="/prior-authorizations"
          className="text-[#0c2340] underline-offset-2 hover:underline"
        >
          Back to Prior Authorization Queue
        </Link>
        <Link
          href={`/patients/${patient.id}`}
          className="text-[#0c2340] underline-offset-2 hover:underline"
        >
          View Patient Profile
        </Link>
      </div>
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
              <dt className="text-xs tracking-wide text-slate-500 uppercase">Service</dt>
              <dd className="font-medium text-slate-900">{authorization.service}</dd>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-slate-500 uppercase">
                Primary Payer
              </dt>
              <dd className="font-medium text-slate-900">
                {patient.insurance.primaryPayer}
              </dd>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-slate-500 uppercase">Case ID</dt>
              <dd className="font-medium text-slate-900">{authorization.id}</dd>
            </div>
          </dl>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
          <p className="text-xs tracking-wide text-slate-500 uppercase">
            Current Authorization Status
          </p>
          <p className="mt-1">
            <OperationalBadge
              label={authorization.queueStatus}
              tone={queueStatusTone(authorization.queueStatus)}
            />
          </p>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Fictional development data — no real patient information.
      </p>
    </header>
  );
}
