import { DefinitionList } from "@/components/patients/definition-list";
import { OperationalBadge } from "@/components/patients/operational-badge";
import type { VobWorkspaceRecord } from "@/types/vob-workspace";

export function PaRequirementPanel({ vob }: { vob: VobWorkspaceRecord }) {
  const required = vob.paRequirement;
  const tone =
    required === "YES" ? "attention" : required === "NO" ? "positive" : "warning";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">
        4. Prior Authorization Requirement
      </h2>
      <p className="mt-3">
        <span className="mr-2 text-sm text-slate-600">Prior Authorization Required?</span>
        <OperationalBadge label={required} tone={tone} />
      </p>
      <p className="mt-1 text-xs text-slate-500">UNKNOWN is never treated as NO.</p>

      {required === "YES" ? (
        <div className="mt-4">
          <p className="rounded-lg border border-sky-200 border-l-4 border-l-sky-600 bg-sky-50 px-4 py-3 text-[15px] text-slate-900">
            Prior authorization is required for this service.
          </p>
          <div className="mt-4">
            <DefinitionList
              fields={[
                { label: "Service", value: vob.pa.service },
                { label: "Payer", value: vob.pa.payer },
                { label: "Requirement source", value: vob.pa.requirementSource },
                { label: "Reference number", value: vob.pa.referenceNumber },
                { label: "Requirement verified date", value: vob.pa.verifiedDate },
              ]}
            />
          </div>
          <button
            type="button"
            className="mt-4 rounded-lg bg-[#0c2340] px-3 py-2 text-sm font-medium text-white"
          >
            Create Prior Authorization
          </button>
        </div>
      ) : null}

      {required === "NO" ? (
        <div className="mt-4">
          <p className="rounded-lg border border-slate-200 border-l-4 border-l-teal-600 bg-teal-50 px-4 py-3 text-[15px] text-slate-900">
            No prior authorization requirement recorded based on the verification
            evidence below.
          </p>
          <div className="mt-4">
            <DefinitionList
              fields={[
                { label: "Requirement Source", value: vob.pa.requirementSource },
                { label: "Reference Number", value: vob.pa.referenceNumber },
                { label: "Verified Date", value: vob.pa.verifiedDate },
              ]}
            />
          </div>
        </div>
      ) : null}

      {required === "UNKNOWN" ? (
        <p
          className="mt-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
          role="status"
        >
          Prior authorization requirement is unresolved. Human review required
          before treatment authorization workflow continues.
        </p>
      ) : null}
    </section>
  );
}
