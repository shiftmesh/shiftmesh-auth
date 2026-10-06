import type { PatientAuthorizationSummary } from "@/types/patient";

export function AuthorizationSnapshot({
  authorization,
}: {
  authorization: PatientAuthorizationSummary;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">Authorization Snapshot</h2>
      <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">
            Authorization Number
          </dt>
          <dd className="mt-1 text-[15px] text-slate-900">
            {authorization.authorizationNumber}
          </dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Service</dt>
          <dd className="mt-1 text-[15px] text-slate-900">{authorization.service}</dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Effective Date</dt>
          <dd className="mt-1 text-[15px] text-slate-900">{authorization.effectiveDate}</dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Expiration Date</dt>
          <dd className="mt-1 text-[15px] text-slate-900">{authorization.expirationDate}</dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Authorized Units</dt>
          <dd className="mt-1 text-[15px] text-slate-900 tabular-nums">
            {authorization.approvedUnits}
          </dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Used Units</dt>
          <dd className="mt-1 text-[15px] text-slate-900 tabular-nums">
            {authorization.usedUnits}
          </dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Remaining Units</dt>
          <dd className="mt-1 text-[15px] font-semibold text-slate-900 tabular-nums">
            {authorization.remainingUnits}
          </dd>
        </div>
      </dl>
    </section>
  );
}
