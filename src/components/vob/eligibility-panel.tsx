import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import { formatEligibilityStatus } from "@/lib/patients/coverage";
import {
  formatOptionalDate,
  formatOptionalText,
  type VobWorkspace,
} from "@/lib/vob/model";

export function EligibilityPanel({ workspace }: { workspace: VobWorkspace }) {
  const eligibility = workspace.vobCase.eligibilityStatus;
  const label = formatEligibilityStatus(eligibility);
  const tone =
    eligibility === "active"
      ? "positive"
      : eligibility === "inactive"
        ? "negative"
        : eligibility === "unable_to_verify"
          ? "attention"
          : "warning";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">2. VOB eligibility</h2>
      <p className="mt-1 mb-4 text-sm leading-6 text-slate-600">
        This status is the snapshot stored on the verification case. It does not change
        the insurance policy, and it is not prior authorization approval.
      </p>
      <p className="mb-4">
        <OperationalBadge label={label} tone={tone} />
      </p>
      {eligibility === "inactive" ? (
        <p
          className="mb-4 rounded-lg border border-red-200 border-l-4 border-l-red-600 bg-red-50 px-4 py-3 text-[15px] text-red-900"
          role="alert"
        >
          This verification recorded inactive eligibility. That is separate from the
          insurance policy status above.
        </p>
      ) : null}
      {eligibility === "unable_to_verify" ? (
        <p
          className="mb-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          Eligibility could not be confirmed on this case. Unable to verify is not
          inactive coverage.
        </p>
      ) : null}
      <DefinitionList
        fields={[
          { label: "VOB eligibility", value: label },
          {
            label: "Effective date",
            value: formatOptionalDate(workspace.vobCase.eligibilityEffectiveOn),
          },
          {
            label: "Termination date",
            value: formatOptionalDate(workspace.vobCase.eligibilityTerminationOn),
          },
          {
            label: "Payer coverage wording",
            value: formatOptionalText(workspace.vobCase.coverageStatusText),
          },
          {
            label: "Verification source",
            value: formatOptionalText(workspace.vobCase.verificationSource),
          },
          {
            label: "Reference number",
            value: formatOptionalText(workspace.vobCase.eligibilityReferenceNumber),
          },
        ]}
      />
    </section>
  );
}
