import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import type { VobWorkspaceRecord } from "@/types/vob-workspace";

export function BenefitsPanel({ vob }: { vob: VobWorkspaceRecord }) {
  const coverageTone =
    vob.benefits.serviceCoverage === "Covered"
      ? "positive"
      : vob.benefits.serviceCoverage === "Not Covered"
        ? "negative"
        : "warning";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">
        3. Behavioral Health Benefits
      </h2>
      <p className="mt-1 mb-4 text-sm text-slate-600">
        Displayed benefit fields only. This screen does not calculate patient
        responsibility.
      </p>
      <DefinitionList
        fields={[
          { label: "Behavioral Health Coverage", value: vob.benefits.behavioralHealthCoverage },
          { label: "In-Network Status", value: vob.benefits.inNetworkStatus },
          { label: "Copay", value: vob.benefits.copay },
          { label: "Coinsurance", value: vob.benefits.coinsurance },
          { label: "Deductible", value: vob.benefits.deductible },
          { label: "Deductible Met", value: vob.benefits.deductibleMet },
          { label: "Deductible Remaining", value: vob.benefits.deductibleRemaining },
          { label: "Out-of-Pocket Maximum", value: vob.benefits.oopMaximum },
          { label: "OOP Met", value: vob.benefits.oopMet },
          { label: "OOP Remaining", value: vob.benefits.oopRemaining },
        ]}
      />
      <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
        <p className="text-xs tracking-wide text-slate-500 uppercase">Service</p>
        <p className="mt-1 text-[15px] font-semibold text-slate-900">
          {vob.benefits.service}
        </p>
        <p className="mt-2">
          <span className="mr-2 text-sm text-slate-600">Coverage</span>
          <OperationalBadge
            label={vob.benefits.serviceCoverage}
            tone={coverageTone}
          />
        </p>
      </div>
    </section>
  );
}
