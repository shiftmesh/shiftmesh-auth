import { DefinitionList } from "@/components/patients/definition-list";
import type { VobWorkspaceRecord } from "@/types/vob-workspace";

export function VerificationEvidence({ vob }: { vob: VobWorkspaceRecord }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">5. Verification Evidence</h2>
      <p className="mt-1 mb-4 text-sm text-slate-600">
        Operational notes only. File upload is not available in this prototype.
      </p>
      <DefinitionList
        fields={[
          { label: "Verification Method", value: vob.evidence.method },
          { label: "Verified By", value: vob.evidence.verifiedBy },
          { label: "Verification Date", value: vob.evidence.verificationDate },
          { label: "Payer Representative", value: vob.evidence.payerRepresentative },
          { label: "Reference Number", value: vob.evidence.referenceNumber },
          { label: "Source Notes", value: vob.evidence.sourceNotes },
        ]}
      />
      <div className="mt-5 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
        <p className="text-sm font-medium text-slate-800">
          Evidence / Supporting Documentation
        </p>
        <p className="mt-1 text-sm text-slate-500">
          Placeholder only. Document upload is not implemented.
        </p>
      </div>
    </section>
  );
}
