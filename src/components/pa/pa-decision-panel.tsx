import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

export function PaDecisionPanel({ authorization }: { authorization: PriorAuthorizationCase }) {
  const decision = authorization.decision;
  const tone =
    decision.kind === "Approved"
      ? "positive"
      : decision.kind === "Partial Approval"
        ? "attention"
        : decision.kind === "Denied"
          ? "negative"
          : "neutral";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">6. Decision</h2>
      <p className="mt-3">
        <OperationalBadge label={decision.kind} tone={tone} />
      </p>

      {decision.kind === "Approved" ? (
        <p className="mt-4 rounded-lg border border-teal-200 border-l-4 border-l-teal-600 bg-teal-50 px-4 py-3 text-[15px] text-slate-900">
          Approved. Track utilization and expiration on this same historical authorization.
        </p>
      ) : null}

      {decision.kind === "Partial Approval" ? (
        <p
          className="mt-4 rounded-lg border border-sky-200 border-l-4 border-l-sky-600 bg-sky-50 px-4 py-3 text-[15px] text-slate-900"
          role="status"
        >
          Partial approval is not full approval. Requested units and approved units differ.
          Human review is required.
        </p>
      ) : null}

      {decision.kind === "Denied" ? (
        <p
          className="mt-4 rounded-lg border border-red-200 border-l-4 border-l-red-600 bg-red-50 px-4 py-3 text-[15px] text-red-950"
          role="status"
        >
          Denied. ShiftMesh Auth does not automatically create or submit an appeal.
        </p>
      ) : null}

      <div className="mt-4">
        <DefinitionList
          fields={[
            { label: "Decision date", value: decision.decisionDate },
            { label: "Authorization number", value: decision.authorizationNumber },
            { label: "Approved service", value: decision.approvedService },
            { label: "Effective date", value: decision.effectiveDate },
            { label: "Expiration date", value: decision.expirationDate },
            { label: "Requested units", value: String(decision.requestedUnits) },
            { label: "Approved units", value: String(decision.approvedUnits) },
            { label: "Payer reference", value: decision.payerReference },
            { label: "Denial reason category", value: decision.denialReasonCategory },
            { label: "Payer explanation", value: decision.denialExplanation },
          ]}
        />
      </div>
      {decision.appealRecommendedForReview ? (
        <div className="mt-4">
          <p className="text-sm text-slate-600">
            Appeal may be recommended for human review only.
          </p>
          <button
            type="button"
            className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800"
          >
            Recommend appeal for review
          </button>
        </div>
      ) : null}
    </section>
  );
}
