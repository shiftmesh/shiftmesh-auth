import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import type { VobWorkspaceRecord } from "@/types/vob-workspace";

export function EligibilityPanel({ vob }: { vob: VobWorkspaceRecord }) {
  const { eligibilityStatus, eligibility } = vob;
  const tone =
    eligibilityStatus === "Active"
      ? "positive"
      : eligibilityStatus === "Pending"
        ? "warning"
        : "negative";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">2. Eligibility</h2>
      <p className="mt-1 mb-4">
        <OperationalBadge label={eligibilityStatus} tone={tone} />
      </p>
      {eligibilityStatus === "Inactive" ? (
        <p
          className="mb-4 rounded-lg border border-red-200 border-l-4 border-l-red-600 bg-red-50 px-4 py-3 text-[15px] text-red-900"
          role="alert"
        >
          Coverage appears inactive. Stop authorization workflow and review insurance
          information.
        </p>
      ) : null}
      {eligibilityStatus === "Unable to Verify" ? (
        <p
          className="mb-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          Eligibility could not be confirmed. Human review required. Inability to
          verify is not treated as inactive coverage.
        </p>
      ) : null}
      {eligibilityStatus === "Active" ? (
        <p className="mb-4 text-sm text-slate-600">
          Active eligibility. Continue benefits verification.
        </p>
      ) : null}
      <DefinitionList
        fields={[
          { label: "Eligibility Status", value: eligibilityStatus },
          { label: "Effective Date", value: eligibility.effectiveDate },
          { label: "Termination Date", value: eligibility.terminationDate },
          { label: "Coverage Status", value: eligibility.coverageStatus },
          { label: "Verification Date", value: eligibility.verificationDate },
          { label: "Verification Method", value: eligibility.verificationMethod },
          { label: "Verification Source", value: eligibility.verificationSource },
          { label: "Reference Number", value: eligibility.referenceNumber },
        ]}
      />
    </section>
  );
}
