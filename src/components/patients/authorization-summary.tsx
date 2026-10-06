import Link from "next/link";
import {
  OperationalBadge,
  authorizationBadgeTone,
} from "@/components/patients/operational-badge";
import {
  RISK_CARD_CLASS,
  authorizationRisk,
  authorizationRiskNotes,
} from "@/lib/authorization-display";
import { getPaCaseForPatient } from "@/data/prior-authorizations";
import type { PatientAuthorizationSummary } from "@/types/patient";

function Metric({
  label,
  value,
  emphasize = false,
  riskClass,
}: {
  label: string;
  value: string;
  emphasize?: boolean;
  riskClass?: string;
}) {
  return (
    <div className={`rounded-lg border bg-slate-50 px-3 py-3 ${riskClass ?? "border-slate-200"}`}>
      <dt className="text-xs tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd
        className={`mt-1 ${emphasize ? "text-xl font-semibold text-slate-900" : "text-[15px] font-medium text-slate-900"}`}
      >
        {value}
      </dd>
    </div>
  );
}

export function AuthorizationSummary({
  patientId,
  authorization,
}: {
  patientId: string;
  authorization: PatientAuthorizationSummary;
}) {
  const showUtilization = authorization.approvedUnits > 0;
  const usedLabel = `${authorization.usedUnits} of ${authorization.approvedUnits} units used`;
  const remainingLabel = `${authorization.remainingUnits} remaining`;
  const usedPercent = showUtilization
    ? Math.min(100, Math.round((authorization.usedUnits / authorization.approvedUnits) * 100))
    : 0;
  const risk = authorizationRisk(authorization);
  const notes = authorizationRiskNotes(authorization);
  const expirationNote = notes.find((note) => note.toLowerCase().includes("expir"));
  const unitsNote = notes.find((note) => note.toLowerCase().includes("unit"));
  const paCase = getPaCaseForPatient(patientId);
  const workspaceHref = paCase
    ? `/prior-authorizations/${paCase.id}`
    : "/prior-authorizations";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Authorization summary</h2>
          <p className="mt-1 text-sm text-slate-600">
            Read-only operational view. Open the workspace to work the authorization case.
          </p>
        </div>
        <Link
          href={workspaceHref}
          className="rounded-lg bg-[#0c2340] px-3 py-2 text-sm font-medium text-white"
        >
          Open Authorization Workspace
        </Link>
      </div>

      <p className="mb-4">
        <OperationalBadge
          label={authorization.status}
          tone={authorizationBadgeTone(authorization.status)}
        />
      </p>

      {notes.length > 0 ? (
        <div
          className={`mb-5 rounded-lg border px-4 py-3 text-sm text-slate-800 ${RISK_CARD_CLASS[risk]}`}
          role="status"
        >
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      ) : null}

      {showUtilization ? (
        <div className="mb-6">
          <p className="text-xl font-semibold text-slate-900">
            {usedLabel}
            <span className="font-medium text-slate-700"> — {remainingLabel}</span>
          </p>
          <div
            className="mt-3 h-3 overflow-hidden rounded-full bg-slate-200"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={authorization.approvedUnits}
            aria-valuenow={authorization.usedUnits}
            aria-label={`${usedLabel} — ${remainingLabel}`}
          >
            <div
              className="h-full rounded-full bg-[#0c2340]"
              style={{ width: `${usedPercent}%` }}
            />
          </div>
        </div>
      ) : null}

      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Metric label="Authorization Status" value={authorization.status} emphasize />
        <Metric label="Authorization Number" value={authorization.authorizationNumber} emphasize />
        <Metric label="Service" value={authorization.service} emphasize />
        <Metric label="Effective Date" value={authorization.effectiveDate} />
        <Metric
          label="Expiration Date"
          value={authorization.expirationDate}
          emphasize
          riskClass={expirationNote ? RISK_CARD_CLASS[risk] : undefined}
        />
        <Metric label="Approved Units" value={String(authorization.approvedUnits)} emphasize />
        <Metric label="Used Units" value={String(authorization.usedUnits)} emphasize />
        <Metric
          label="Remaining Units"
          value={String(authorization.remainingUnits)}
          emphasize
          riskClass={unitsNote ? RISK_CARD_CLASS[risk] : undefined}
        />
        <Metric label="Payer Reference" value={authorization.payerReference} />
        <Metric label="Last Payer Follow-Up" value={authorization.lastPayerFollowUp} />
      </dl>
    </section>
  );
}
