import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import { PA_FOLLOW_UP_DAYS } from "@/types/prior-authorization";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

export function PaSubmissionPanel({
  authorization,
}: {
  authorization: PriorAuthorizationCase;
}) {
  const submitted = authorization.submission.submitted;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">4. Submission</h2>
      <p className="mt-1 text-sm text-slate-600">
        This prototype does not send anything to a payer. Submission values are fictional.
      </p>
      <p className="mt-3">
        <OperationalBadge
          label={submitted ? "Submitted" : "Not submitted"}
          tone={submitted ? "attention" : "neutral"}
        />
      </p>
      {authorization.submissionBlocked ? (
        <p
          className="mt-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          Submission is blocked until required documentation is complete.
        </p>
      ) : null}
      {submitted ? (
        <p className="mt-4 rounded-lg border border-sky-200 border-l-4 border-l-sky-600 bg-sky-50 px-4 py-3 text-[15px] text-slate-900">
          Submitted. Case moves to pending payer review. Initial follow-up rule
          (configurable, not a payer rule): {PA_FOLLOW_UP_DAYS} days after submission.
        </p>
      ) : null}
      <div className="mt-4">
        <DefinitionList
          fields={[
            { label: "Submission date", value: authorization.submission.submissionDate },
            { label: "Submission method", value: authorization.submission.submissionMethod },
            { label: "Payer", value: authorization.submission.payer },
            {
              label: "Payer reference / confirmation",
              value: authorization.submission.confirmationNumber,
            },
            { label: "Submitted by", value: authorization.submission.submittedBy },
            { label: "Follow-up due", value: authorization.submission.followUpDue },
          ]}
        />
      </div>
    </section>
  );
}
