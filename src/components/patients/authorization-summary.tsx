import { DefinitionList } from "@/components/patients/definition-list";
import {
  OperationalBadge,
  authorizationBadgeTone,
} from "@/components/patients/operational-badge";
import type { PatientAuthorizationSummary } from "@/types/patient";

export function AuthorizationSummary({
  authorization,
}: {
  authorization: PatientAuthorizationSummary;
}) {
  const showUtilization = authorization.approvedUnits > 0;
  const usedLabel = `${authorization.usedUnits} of ${authorization.approvedUnits} units used`;
  const remainingLabel = `${authorization.remainingUnits} remaining`;
  const usedPercent = showUtilization
    ? Math.min(100, Math.round((authorization.usedUnits / authorization.approvedUnits) * 100))
    : 0;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Authorization summary</h2>
          <p className="mt-1 text-sm text-slate-600">
            Read-only operational view. The authorization workspace is not included
            in this feature.
          </p>
        </div>
        <button
          type="button"
          className="rounded-lg bg-[#0c2340] px-3 py-2 text-sm font-medium text-white"
        >
          Open Authorization Workspace
        </button>
      </div>
      <p className="mb-4">
        <OperationalBadge
          label={authorization.status}
          tone={authorizationBadgeTone(authorization.status)}
        />
      </p>
      {showUtilization ? (
        <div className="mb-6">
          <p className="text-[15px] font-medium text-slate-900">
            {usedLabel}
            <span className="font-normal text-slate-600"> · {remainingLabel}</span>
          </p>
          <div
            className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={authorization.approvedUnits}
            aria-valuenow={authorization.usedUnits}
            aria-label={usedLabel}
          >
            <div
              className="h-full rounded-full bg-[#0c2340]"
              style={{ width: `${usedPercent}%` }}
            />
          </div>
        </div>
      ) : null}
      <DefinitionList
        fields={[
          { label: "Authorization Status", value: authorization.status },
          { label: "Authorization Number", value: authorization.authorizationNumber },
          { label: "Service", value: authorization.service },
          { label: "Requested Units", value: String(authorization.requestedUnits) },
          { label: "Approved Units", value: String(authorization.approvedUnits) },
          { label: "Used Units", value: String(authorization.usedUnits) },
          { label: "Remaining Units", value: String(authorization.remainingUnits) },
          { label: "Effective Date", value: authorization.effectiveDate },
          { label: "Expiration Date", value: authorization.expirationDate },
          { label: "Payer Reference", value: authorization.payerReference },
          { label: "Last Payer Follow-Up", value: authorization.lastPayerFollowUp },
        ]}
      />
    </section>
  );
}
