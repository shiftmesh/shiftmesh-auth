import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import {
  formatOptionalDate,
  formatOptionalText,
  formatRequirementAnswer,
  type VobWorkspace,
} from "@/lib/vob/model";

export function PaRequirementPanel({ workspace }: { workspace: VobWorkspace }) {
  const { vobCase } = workspace;
  const answer = vobCase.paRequirement;
  const tone = answer === "yes" ? "attention" : answer === "no" ? "positive" : "warning";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">
        4. Prior authorization requirement
      </h2>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        Yes means this verification recorded a requirement. It is not prior authorization
        approval, and it does not open an authorization case.
      </p>
      <p className="mt-3">
        <span className="mr-2 text-sm text-slate-600">Prior authorization required?</span>
        <OperationalBadge label={formatRequirementAnswer(answer)} tone={tone} />
      </p>
      <p className="mt-1 text-xs text-slate-500">Unknown is never treated as no.</p>
      {answer === "unknown" ? (
        <p
          className="mt-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          The prior authorization requirement is unresolved on this case.
        </p>
      ) : null}
      <div className="mt-4">
        <DefinitionList
          fields={[
            { label: "Referral required", value: formatRequirementAnswer(vobCase.referralRequired) },
            { label: "Service", value: formatOptionalText(vobCase.requirementService) },
            { label: "Requirement source", value: formatOptionalText(vobCase.requirementSource) },
            {
              label: "Reference number",
              value: formatOptionalText(vobCase.requirementReferenceNumber),
            },
            {
              label: "Requirement verified date",
              value: formatOptionalDate(vobCase.requirementVerifiedOn),
            },
          ]}
        />
      </div>
    </section>
  );
}
