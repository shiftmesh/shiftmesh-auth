import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

export function PaFollowUpPanel({ authorization }: { authorization: PriorAuthorizationCase }) {
  const followUp = authorization.followUp;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">5. Payer follow-up</h2>
      {followUp.overdue ? (
        <p
          className="mt-4 rounded-lg border border-red-200 border-l-4 border-l-red-600 bg-red-50 px-4 py-3 text-[15px] text-red-950"
          role="status"
        >
          Payer follow-up is overdue.
        </p>
      ) : null}
      {followUp.additionalInformationRequested ? (
        <p
          className="mt-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          Additional information requested. This case is not progressing until the
          requested items are addressed.
        </p>
      ) : null}
      <p className="mt-4">
        <OperationalBadge
          label={
            followUp.additionalInformationRequested
              ? "Additional Information Requested"
              : followUp.overdue
                ? "Follow-up overdue"
                : "Follow-up on track"
          }
          tone={
            followUp.additionalInformationRequested
              ? "warning"
              : followUp.overdue
                ? "negative"
                : "neutral"
          }
        />
      </p>
      <div className="mt-4">
        <DefinitionList
          fields={[
            { label: "Last payer follow-up", value: followUp.lastFollowUp },
            { label: "Next follow-up due", value: followUp.nextFollowUpDue },
            { label: "Payer representative", value: followUp.payerRepresentative },
            { label: "Reference number", value: followUp.referenceNumber },
            { label: "Follow-up notes", value: followUp.notes },
            {
              label: "Requested information",
              value: followUp.additionalInformationDetail,
            },
          ]}
        />
      </div>
    </section>
  );
}
