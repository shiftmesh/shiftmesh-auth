import { DefinitionList } from "@/components/patients/definition-list";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { formatPatientTimestamp } from "@/lib/patients/format";
import type { OrganizationPatient } from "@/lib/patients/types";

export function PatientRecordPanel({ patient }: { patient: OrganizationPatient }) {
  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Patient record</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Fields stored on the organization patient record.
        </p>
        <div className="mt-5">
          <DefinitionList
            fields={[
              { label: "Patient code", value: patient.patientCode },
              { label: "Name", value: patient.displayName },
              { label: "Program", value: patient.program },
              { label: "Created", value: formatPatientTimestamp(patient.createdAt) },
              { label: "Last updated", value: formatPatientTimestamp(patient.updatedAt) },
            ]}
          />
        </div>
      </section>
      <PatientStatusPanel title="Insurance and authorization details are not on this record">
        Verification of benefits, authorization, documents, and activity stay unavailable
        until those tables are connected. This profile shows the patient code, name,
        program, and timestamps only.
      </PatientStatusPanel>
    </div>
  );
}
