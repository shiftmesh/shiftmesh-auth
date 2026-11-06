import type { DocumentationProposal } from "@/lib/prior-authorization/documentation/types";
import { staffDocumentationExceptions } from "@/lib/prior-authorization/documentation/evaluate";

const READINESS_LABEL = {
  complete: "Complete",
  incomplete: "Incomplete",
  unknown: "Unknown",
} as const;

export function PaDocumentationExceptions({
  items,
}: {
  items: readonly { caseCode: string; proposal: DocumentationProposal }[];
}) {
  const exceptions = staffDocumentationExceptions(items);
  return (
    <section
      aria-label="Documentation exceptions"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <h2 className="text-lg font-semibold text-slate-900">Documentation exceptions</h2>
      <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
        Simulated documentation rules compare structured checklist indicators with the
        applicable service. Missing, conflicting, outdated, or unknown results stay here.
        A complete indicator is not a clinical finding, a signature, or billing authorization.
      </p>
      {exceptions.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">No documentation exceptions are waiting.</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-200">
          {exceptions.map((item) => (
            <li key={item.caseCode} className="py-3">
              <p className="font-medium text-slate-900">
                {item.caseCode} · {READINESS_LABEL[item.proposal.readiness]}
                {item.proposal.exception ? ` · ${item.proposal.exception}` : ""}
              </p>
              <p className="mt-1 text-sm text-slate-600">{item.proposal.reason}</p>
              {item.proposal.missingItemCodes.length > 0 ? (
                <p className="mt-1 text-sm text-slate-600">
                  Missing items: {item.proposal.missingItemCodes.join(", ")}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
