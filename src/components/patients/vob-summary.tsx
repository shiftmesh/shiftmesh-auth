import Link from "next/link";
import { DefinitionList } from "@/components/patients/definition-list";
import type { PatientVobSummary } from "@/types/patient";

export function VobSummary({
  patientId,
  vob,
}: {
  patientId: string;
  vob: PatientVobSummary;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">VOB summary</h2>
          <p className="mt-1 text-sm text-slate-600">
            Read-only operational view. Open the workspace to complete verification.
          </p>
        </div>
        <Link
          href={`/vob/${patientId}`}
          className="rounded-lg bg-[#0c2340] px-3 py-2 text-sm font-medium text-white"
        >
          Open VOB Workspace
        </Link>
      </div>
      <DefinitionList
        fields={[
          { label: "Eligibility", value: vob.eligibility },
          { label: "Plan status", value: vob.planStatus },
          { label: "Behavioral health coverage", value: vob.behavioralHealthCoverage },
          { label: "Copay", value: vob.copay },
          { label: "Coinsurance", value: vob.coinsurance },
          { label: "Deductible", value: vob.deductible },
          { label: "Deductible remaining", value: vob.deductibleRemaining },
          { label: "Out-of-pocket maximum", value: vob.oopMaximum },
          { label: "OOP remaining", value: vob.oopRemaining },
          { label: "Prior authorization required?", value: vob.priorAuthRequired },
          { label: "Referral required?", value: vob.referralRequired },
          { label: "Last verified", value: vob.lastVerified },
          { label: "Verification source", value: vob.verificationSource },
        ]}
      />
    </section>
  );
}
