import type { RequirementProposal } from "@/lib/prior-authorization/requirement/types";

const ANSWER_LABEL = {
  required: "Required",
  not_required: "Not required",
  unknown: "Unknown",
} as const;

export function PaRequirementExceptions({
  items,
}: {
  items: readonly { caseCode: string; proposal: RequirementProposal }[];
}) {
  const exceptions = items.filter((item) => item.proposal.exception !== null);
  return (
    <section
      aria-label="Prior authorization requirement exceptions"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <h2 className="text-lg font-semibold text-slate-900">Requirement exceptions</h2>
      <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
        Simulated payer rules propose whether prior authorization is required. An unknown,
        incomplete, outdated, or conflicting result is not treated as not required. A proposal
        does not submit a request, record approval, or authorize billing.
      </p>
      {exceptions.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">No requirement exceptions are waiting.</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-200">
          {exceptions.map((item) => (
            <li key={item.caseCode} className="py-3">
              <p className="font-medium text-slate-900">
                {item.caseCode} · {ANSWER_LABEL[item.proposal.answer]} · {item.proposal.exception}
              </p>
              <p className="mt-1 text-sm text-slate-600">{item.proposal.reason}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function requirementAnswerLabel(answer: RequirementProposal["answer"]) {
  return ANSWER_LABEL[answer];
}
