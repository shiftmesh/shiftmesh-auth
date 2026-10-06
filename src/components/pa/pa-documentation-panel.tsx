import { OperationalBadge } from "@/components/patients/operational-badge";
import { documentationCompleteness } from "@/data/prior-authorizations";
import type { PaDocStatus, PriorAuthorizationCase } from "@/types/prior-authorization";

function docTone(status: PaDocStatus) {
  if (status === "Complete") {
    return "positive" as const;
  }
  if (status === "Missing") {
    return "negative" as const;
  }
  return "neutral" as const;
}

export function PaDocumentationPanel({
  authorization,
}: {
  authorization: PriorAuthorizationCase;
}) {
  const { complete, required } = documentationCompleteness(authorization.documents);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">2. Documentation checklist</h2>
      <p className="mt-1 text-sm text-slate-600">
        Completeness is required packet items only. It is not approval probability,
        medical necessity, or likelihood of payer payment.
      </p>
      <p className="mt-4 text-[15px] font-medium text-slate-900">
        Documentation Completeness: {complete} of {required} required items complete
      </p>
      {authorization.submissionBlocked ? (
        <p
          className="mt-3 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          Required documentation is missing. Status remains Documentation Required.
          Submission is blocked.
        </p>
      ) : null}
      <ul className="mt-5 divide-y divide-slate-100">
        {authorization.documents.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 py-3">
            <span className="text-[15px] text-slate-800">{item.name}</span>
            <OperationalBadge label={item.status} tone={docTone(item.status)} />
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-slate-500">
        Fictional operational checklist — no clinical notes and no real PHI.
      </p>
    </section>
  );
}
