import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

export function PaReviewPanel({ authorization }: { authorization: PriorAuthorizationCase }) {
  const review = authorization.review;
  const tone =
    review.status === "Complete"
      ? "positive"
      : review.status === "In review"
        ? "attention"
        : "neutral";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">
        3. Review / ready for submission
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        Documents alone do not mark a case Ready for Submission. Human review must remain
        visible.
      </p>
      <p className="mt-3">
        <OperationalBadge label={review.status} tone={tone} />
      </p>
      {authorization.queueStatus === "Ready for Submission" ? (
        <p className="mt-4 rounded-lg border border-sky-200 border-l-4 border-l-sky-600 bg-sky-50 px-4 py-3 text-[15px] text-slate-900">
          Staff completed human review. This case is ready for submission.
        </p>
      ) : null}
      {authorization.submissionBlocked ? (
        <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[15px] text-slate-800">
          Review is not complete. Missing required documentation blocks submission.
        </p>
      ) : null}
      <div className="mt-4">
        <DefinitionList
          fields={[
            { label: "Reviewed by", value: review.reviewedBy },
            { label: "Review date", value: review.reviewDate },
            { label: "Review notes", value: review.reviewNotes },
          ]}
        />
      </div>
    </section>
  );
}
