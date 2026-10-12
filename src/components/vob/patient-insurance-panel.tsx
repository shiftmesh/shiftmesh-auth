import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import {
  NOT_RECORDED,
  formatCoverageDate,
  formatEligibilityStatus,
} from "@/lib/patients/coverage";
import { formatCoverageRank, type VobWorkspace } from "@/lib/vob/model";

export function PatientInsurancePanel({ workspace }: { workspace: VobWorkspace }) {
  const { patient, coverage } = workspace;
  const eligibility = formatEligibilityStatus(coverage.eligibilityStatus);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">1. Patient &amp; Insurance</h2>
      <p className="mt-1 mb-4 text-sm leading-6 text-slate-600">
        Insurance eligibility describes this policy. It is separate from the eligibility
        snapshot on the verification case and from prior authorization.
      </p>
      {coverage.superseded ? (
        <p className="mb-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950">
          This policy is no longer the current coverage for the patient. The verification
          case still refers to it.
        </p>
      ) : null}
      <p className="mb-4">
        <OperationalBadge
          label={eligibility}
          tone={
            coverage.eligibilityStatus === "active"
              ? "positive"
              : coverage.eligibilityStatus === "inactive"
                ? "negative"
                : coverage.eligibilityStatus === "unable_to_verify"
                  ? "attention"
                  : "warning"
          }
        />
      </p>
      <DefinitionList
        fields={[
          { label: "Patient", value: patient.displayName },
          { label: "Patient code", value: patient.patientCode },
          { label: "Program", value: patient.program },
          { label: "Coverage", value: formatCoverageRank(coverage.coverageRank) },
          { label: "Payer", value: coverage.payerName },
          { label: "Plan type", value: coverage.planType ?? NOT_RECORDED },
          { label: "Insurance eligibility", value: eligibility },
          { label: "Effective date", value: formatCoverageDate(coverage.effectiveOn) },
          {
            label: "Termination date",
            value: coverage.terminationOn
              ? formatCoverageDate(coverage.terminationOn)
              : NOT_RECORDED,
          },
        ]}
      />
    </section>
  );
}
