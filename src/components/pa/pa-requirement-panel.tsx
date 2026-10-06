import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

export function PaRequirementPanel({
  authorization,
}: {
  authorization: PriorAuthorizationCase;
}) {
  const required = authorization.requirement.required;
  const tone =
    required === "YES" ? "attention" : required === "NO" ? "positive" : "warning";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">
        1. Authorization Requirement
      </h2>
      <p className="mt-3">
        <span className="mr-2 text-sm text-slate-600">Prior Authorization Required?</span>
        <OperationalBadge label={required} tone={tone} />
      </p>
      <p className="mt-1 text-xs text-slate-500">UNKNOWN is never treated as NO.</p>

      {required === "YES" ? (
        <p className="mt-4 rounded-lg border border-sky-200 border-l-4 border-l-sky-600 bg-sky-50 px-4 py-3 text-[15px] text-slate-900">
          Prior authorization is required. Continue the authorization workflow.
        </p>
      ) : null}

      {required === "NO" ? (
        <p className="mt-4 rounded-lg border border-slate-200 border-l-4 border-l-teal-600 bg-teal-50 px-4 py-3 text-[15px] text-slate-900">
          Evidence below shows no authorization is required. Do not create an unnecessary
          authorization case.
        </p>
      ) : null}

      {required === "UNKNOWN" ? (
        <p
          className="mt-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          Prior authorization requirement is unresolved. Human review required. UNKNOWN is
          never treated as NO.
        </p>
      ) : null}

      <div className="mt-4">
        <DefinitionList
          fields={[
            { label: "Evidence source", value: authorization.requirement.evidenceSource },
            { label: "Verification date", value: authorization.requirement.verificationDate },
            { label: "Verified by", value: authorization.requirement.verifiedBy },
            { label: "Payer / reference", value: authorization.requirement.payerReference },
          ]}
        />
      </div>
    </section>
  );
}
