import type { OperationalPatient } from "@/types/patient";

function OverviewStat({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="text-xs font-medium tracking-wide text-slate-500 uppercase">
        {label}
      </h3>
      <p className="mt-2 text-lg font-semibold text-slate-900">{value}</p>
    </article>
  );
}

export function OverviewStats({ patient }: { patient: OperationalPatient }) {
  return (
    <section aria-label="Operational snapshot" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <OverviewStat label="Insurance Status" value={patient.insurance.coverageStatus} />
      <OverviewStat label="VOB Status" value={patient.vobStatus} />
      <OverviewStat label="Authorization Status" value={patient.authorizationStatus} />
      <OverviewStat
        label="Authorization Expiration"
        value={patient.authorization.expirationDate}
      />
      <OverviewStat
        label="Remaining Units"
        value={String(patient.authorization.remainingUnits)}
      />
      <OverviewStat label="Next Required Action" value={patient.nextAction.summary} />
    </section>
  );
}
