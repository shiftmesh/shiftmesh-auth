import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import { EligibilitySubmitButton } from "@/components/vob/eligibility-submit-button";
import {
  ELIGIBILITY_STATUSES,
  formatEligibilityStatus,
  type EligibilityStatus,
} from "@/lib/patients/coverage";
import {
  ELIGIBILITY_TEXT_LIMITS,
  eligibilityCaseIsEditable,
} from "@/lib/vob/eligibility";
import {
  completeVobEligibility,
  saveVobEligibilityDraft,
} from "@/lib/vob/eligibility-action";
import {
  formatChecklistState,
  formatOptionalDate,
  formatOptionalText,
  type VobWorkspace,
} from "@/lib/vob/model";

const fieldClassName =
  "mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base text-slate-900 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200";

export function EligibilityPanel({ workspace }: { workspace: VobWorkspace }) {
  const eligibility = workspace.vobCase.eligibilityStatus;
  const checklistItem = workspace.checklist.find((item) => item.itemCode === "eligibility");
  const label = formatEligibilityStatus(eligibility);
  const editable = eligibilityCaseIsEditable(
    workspace.vobCase.queueStatus,
    workspace.vobCase.completedAt,
  );

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">2. VOB eligibility</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        Record the eligibility finding for this verification case. Saving a draft leaves
        the checklist open. Complete eligibility marks only this checklist item. The
        insurance policy and the rest of the verification stay unchanged.
      </p>
      <p className="mt-3 text-sm text-slate-600">
        Current finding: <OperationalBadge label={label} tone={eligibilityTone(eligibility)} />
        {checklistItem ? (
          <span className="ml-3">
            Checklist: {formatChecklistState(checklistItem.status)}
          </span>
        ) : null}
      </p>
      {eligibility === "inactive" ? (
        <p
          className="mt-4 rounded-lg border border-red-200 border-l-4 border-l-red-600 bg-red-50 px-4 py-3 text-[15px] text-red-900"
          role="alert"
        >
          This finding is inactive eligibility. Inactive remains separate from active coverage
          and from prior authorization approval.
        </p>
      ) : null}
      {eligibility === "unable_to_verify" ? (
        <p
          className="mt-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          This finding is unable to verify. It remains separate from inactive and active coverage.
        </p>
      ) : null}
      {eligibility === "pending" ? (
        <p
          className="mt-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          This finding is pending. Pending remains separate from active coverage.
        </p>
      ) : null}
      {editable ? (
      <form action={saveVobEligibilityDraft} className="mt-5">
        <input type="hidden" name="vobCaseId" value={workspace.vobCase.id} />
        <input type="hidden" name="vobCode" value={workspace.vobCase.vobCode} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="eligibility-status" className="text-sm font-medium text-slate-800">
              Eligibility finding
            </label>
            <select
              id="eligibility-status"
              name="eligibilityStatus"
              defaultValue={eligibility}
              className={fieldClassName}
            >
              {ELIGIBILITY_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {formatEligibilityStatus(status)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="eligibility-source" className="text-sm font-medium text-slate-800">
              Verification source
            </label>
            <input
              id="eligibility-source"
              name="verificationSource"
              type="text"
              defaultValue={workspace.vobCase.verificationSource ?? ""}
              maxLength={ELIGIBILITY_TEXT_LIMITS.verificationSource}
              autoComplete="off"
              className={fieldClassName}
            />
          </div>
          <div>
            <label htmlFor="eligibility-effective" className="text-sm font-medium text-slate-800">
              Effective date
            </label>
            <input
              id="eligibility-effective"
              name="effectiveOn"
              type="date"
              defaultValue={workspace.vobCase.eligibilityEffectiveOn ?? ""}
              className={fieldClassName}
            />
          </div>
          <div>
            <label htmlFor="eligibility-termination" className="text-sm font-medium text-slate-800">
              Termination date
            </label>
            <input
              id="eligibility-termination"
              name="terminationOn"
              type="date"
              defaultValue={workspace.vobCase.eligibilityTerminationOn ?? ""}
              className={fieldClassName}
            />
          </div>
          <div>
            <label htmlFor="eligibility-wording" className="text-sm font-medium text-slate-800">
              Payer coverage wording
            </label>
            <input
              id="eligibility-wording"
              name="coverageStatusText"
              type="text"
              defaultValue={workspace.vobCase.coverageStatusText ?? ""}
              maxLength={ELIGIBILITY_TEXT_LIMITS.coverageStatusText}
              autoComplete="off"
              className={fieldClassName}
            />
          </div>
          <div>
            <label htmlFor="eligibility-reference" className="text-sm font-medium text-slate-800">
              Reference number
            </label>
            <input
              id="eligibility-reference"
              name="referenceNumber"
              type="text"
              defaultValue={workspace.vobCase.eligibilityReferenceNumber ?? ""}
              maxLength={ELIGIBILITY_TEXT_LIMITS.referenceNumber}
              autoComplete="off"
              className={fieldClassName}
            />
          </div>
        </div>
        <p className="mt-4 text-sm leading-6 text-slate-600">
          Completion requires a verification source. An active or inactive finding also
          requires an effective date. Pending and unable to verify can be completed without dates.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <EligibilitySubmitButton
            intent="draft"
            idle="Save draft"
            pendingLabel="Saving…"
            formAction={saveVobEligibilityDraft}
            tone="secondary"
          />
          <EligibilitySubmitButton
            intent="complete"
            idle="Complete eligibility"
            pendingLabel="Completing…"
            formAction={completeVobEligibility}
            tone="primary"
          />
        </div>
      </form>
      ) : (
        <div className="mt-5">
          <p className="mb-4 text-sm leading-6 text-slate-600">
            This verification case is verified, unable to verify, or completed. The stored
            eligibility finding is shown here and cannot be changed.
          </p>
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
        </div>
      )}
    </section>
  );
}

function eligibilityTone(status: EligibilityStatus) {
  if (status === "active") {
    return "positive" as const;
  }
  if (status === "inactive") {
    return "negative" as const;
  }
  if (status === "unable_to_verify") {
    return "attention" as const;
  }
  return "warning" as const;
}
