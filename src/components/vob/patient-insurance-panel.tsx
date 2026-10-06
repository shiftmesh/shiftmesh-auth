import { DefinitionList } from "@/components/patients/definition-list";
import type { OperationalPatient } from "@/types/patient";

export function PatientInsurancePanel({ patient }: { patient: OperationalPatient }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">1. Patient &amp; Insurance</h2>
      <p className="mt-1 mb-4 text-sm text-slate-600">
        Fictional development data — DEMO member and group identifiers only. No SSN.
      </p>
      <DefinitionList
        fields={[
          { label: "Patient", value: patient.displayName },
          { label: "Patient ID", value: patient.id },
          { label: "Program", value: patient.program },
          { label: "Primary Payer", value: patient.insurance.primaryPayer },
          { label: "Demo Member ID", value: patient.insurance.demoMemberId },
          { label: "Demo Group Number", value: patient.insurance.demoGroupNumber },
          { label: "Plan Type", value: patient.insurance.planType },
          { label: "Subscriber Relationship", value: patient.insurance.subscriberRelationship },
        ]}
      />
    </section>
  );
}
