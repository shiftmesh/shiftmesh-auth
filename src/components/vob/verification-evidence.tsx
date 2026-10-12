import { DefinitionList } from "@/components/patients/definition-list";
import { formatPatientTimestamp } from "@/lib/patients/format";
import {
  formatOptionalText,
  formatVerificationMethod,
  type VobEvidenceRecord,
} from "@/lib/vob/model";

function EvidenceCard({ evidence }: { evidence: VobEvidenceRecord }) {
  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <DefinitionList
        fields={[
          { label: "Verification method", value: formatVerificationMethod(evidence.method) },
          { label: "Verified by", value: formatOptionalText(evidence.verifiedByName) },
          { label: "Verified at", value: formatPatientTimestamp(evidence.verifiedAt) },
          {
            label: "Payer representative",
            value: formatOptionalText(evidence.payerRepresentative),
          },
          { label: "Reference number", value: formatOptionalText(evidence.referenceNumber) },
        ]}
      />
    </div>
  );
}

export function VerificationEvidence({ evidence }: { evidence: VobEvidenceRecord[] }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">5. Verification evidence</h2>
      <p className="mt-1 mb-4 text-sm leading-6 text-slate-600">
        Recorded verification events for this case, newest first.
      </p>
      {evidence.length === 0 ? (
        <p className="text-[15px] leading-6 text-slate-600">
          No verification evidence is recorded for this case.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {evidence.map((item) => (
            <EvidenceCard key={item.id} evidence={item} />
          ))}
        </div>
      )}
    </section>
  );
}
