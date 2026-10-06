import {
  RISK_CARD_CLASS,
  authorizationRisk,
  authorizationRiskNotes,
} from "@/lib/authorization-display";
import type { OperationalPatient } from "@/types/patient";

function OverviewStat({
  label,
  value,
  note,
  riskClass,
}: {
  label: string;
  value: string;
  note?: string;
  riskClass?: string;
}) {
  return (
    <article
      className={`rounded-xl border bg-white p-4 shadow-sm ${riskClass ?? "border-slate-200"}`}
    >
      <h3 className="text-xs font-medium tracking-wide text-slate-500 uppercase">
        {label}
      </h3>
      <p className="mt-2 text-xl font-semibold text-slate-900">{value}</p>
      {note ? <p className="mt-1.5 text-sm text-slate-600">{note}</p> : null}
    </article>
  );
}

export function OverviewStats({ patient }: { patient: OperationalPatient }) {
  const risk = authorizationRisk(patient.authorization);
  const notes = authorizationRiskNotes(patient.authorization);
  const expirationNote = notes.find((note) => note.toLowerCase().includes("expir"));
  const unitsNote = notes.find((note) => note.toLowerCase().includes("unit"));

  return (
    <section aria-label="Operational snapshot" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <OverviewStat label="Insurance Status" value={patient.insurance.coverageStatus} />
      <OverviewStat label="VOB Status" value={patient.vobStatus} />
      <OverviewStat label="Authorization Status" value={patient.authorizationStatus} />
      <OverviewStat
        label="Authorization Expiration"
        value={patient.authorization.expirationDate}
        note={expirationNote}
        riskClass={expirationNote ? RISK_CARD_CLASS[risk] : undefined}
      />
      <OverviewStat
        label="Remaining Units"
        value={String(patient.authorization.remainingUnits)}
        note={unitsNote}
        riskClass={unitsNote ? RISK_CARD_CLASS[risk] : undefined}
      />
    </section>
  );
}
