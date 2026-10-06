import { DefinitionList } from "@/components/patients/definition-list";
import type { PatientInsurance } from "@/types/patient";

export function InsuranceSummary({ insurance }: { insurance: PatientInsurance }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">Insurance</h2>
      <p className="mt-1 mb-5 text-sm text-slate-600">
        Fictional development data — not real patient information.
      </p>
      <DefinitionList
        fields={[
          { label: "Primary Payer", value: insurance.primaryPayer },
          { label: "Demo Member ID", value: insurance.demoMemberId },
          { label: "Demo Group Number", value: insurance.demoGroupNumber },
          { label: "Plan Type", value: insurance.planType },
          { label: "Subscriber Relationship", value: insurance.subscriberRelationship },
          { label: "Eligibility Status", value: insurance.eligibilityStatus },
          { label: "Effective Date", value: insurance.effectiveDate },
          { label: "Coverage Status", value: insurance.coverageStatus },
          { label: "Last Verified", value: insurance.lastVerified },
        ]}
      />
    </section>
  );
}
