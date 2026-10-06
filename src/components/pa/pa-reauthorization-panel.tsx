import { DefinitionList } from "@/components/patients/definition-list";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

export function PaReauthorizationPanel({
  authorization,
}: {
  authorization: PriorAuthorizationCase;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">8. Reauthorization</h2>
      <p className="mt-1 text-sm text-slate-600">
        Reauthorization creates a new case. The historical authorization number is
        preserved and is not overwritten.
      </p>
      {authorization.reauthorization.needed ? (
        <p
          className="mt-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          Reauthorization Needed. {authorization.reauthorization.reason}
        </p>
      ) : (
        <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[15px] text-slate-800">
          Reauthorization is not required on this case right now.
        </p>
      )}
      <div className="mt-4">
        <DefinitionList
          fields={[
            {
              label: "Historical authorization number",
              value: authorization.reauthorization.historicalAuthorizationNumber,
            },
            { label: "Reason", value: authorization.reauthorization.reason },
          ]}
        />
      </div>
      <button
        type="button"
        className="mt-4 rounded-lg bg-[#0c2340] px-3 py-2 text-sm font-medium text-white"
      >
        Begin reauthorization review
      </button>
      <p className="mt-2 text-xs text-slate-500">
        Visual only in this prototype. A future case would be created without replacing{" "}
        {authorization.reauthorization.historicalAuthorizationNumber}.
      </p>
    </section>
  );
}
