import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import { NOT_RECORDED } from "@/lib/patients/coverage";
import {
  formatMoney,
  formatNetworkStatus,
  formatOptionalText,
  formatPercent,
  formatServiceCoverage,
  type VobWorkspace,
} from "@/lib/vob/model";

export function BenefitsPanel({ workspace }: { workspace: VobWorkspace }) {
  const { vobCase } = workspace;
  const serviceCoverage = vobCase.serviceCoverage;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">3. Benefits</h2>
      <p className="mt-1 mb-4 text-sm leading-6 text-slate-600">
        Amounts stay blank until they are recorded. A missing deductible or
        out-of-pocket amount is not treated as zero.
      </p>
      <DefinitionList
        fields={[
          {
            label: "Behavioral health coverage",
            value: formatOptionalText(vobCase.behavioralHealthCoverage),
          },
          {
            label: "Network status",
            value: vobCase.networkStatus
              ? formatNetworkStatus(vobCase.networkStatus)
              : NOT_RECORDED,
          },
          { label: "Copay", value: formatMoney(vobCase.copayAmount) },
          { label: "Coinsurance", value: formatPercent(vobCase.coinsurancePercent) },
          { label: "Deductible", value: formatMoney(vobCase.deductibleAmount) },
          { label: "Deductible met", value: formatMoney(vobCase.deductibleMetAmount) },
          { label: "Deductible remaining", value: formatMoney(workspace.deductibleRemaining) },
          { label: "Out-of-pocket maximum", value: formatMoney(vobCase.oopMaximumAmount) },
          { label: "Out-of-pocket met", value: formatMoney(vobCase.oopMetAmount) },
          { label: "Out-of-pocket remaining", value: formatMoney(workspace.oopRemaining) },
        ]}
      />
      <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
        <p className="text-xs tracking-wide text-slate-500 uppercase">Service</p>
        <p className="mt-1 text-[15px] font-semibold text-slate-900">
          {formatOptionalText(vobCase.serviceName)}
        </p>
        <p className="mt-2">
          <span className="mr-2 text-sm text-slate-600">Coverage</span>
          {serviceCoverage ? (
            <OperationalBadge
              label={formatServiceCoverage(serviceCoverage)}
              tone={
                serviceCoverage === "covered"
                  ? "positive"
                  : serviceCoverage === "not_covered"
                    ? "negative"
                    : "warning"
              }
            />
          ) : (
            <span className="text-[15px] text-slate-900">{NOT_RECORDED}</span>
          )}
        </p>
      </div>
    </section>
  );
}
