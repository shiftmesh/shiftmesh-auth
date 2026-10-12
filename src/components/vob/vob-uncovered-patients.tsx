import Link from "next/link";
import type { VobQueuePatient } from "@/lib/vob/model";

export function VobUncoveredPatients({
  patients,
  total,
  query,
}: {
  patients: VobQueuePatient[];
  total: number;
  query: string;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <header className="mb-4">
        <h2 className="text-lg font-semibold text-slate-900">No current insurance</h2>
        <p className="mt-1 max-w-3xl text-[15px] leading-6 text-slate-600">
          These patients have no current primary or secondary policy, so they are not
          verification cases. This count is patients, separate from the policy count
          above. VOB status and priority filters do not apply here.
        </p>
      </header>
      {patients.length === 0 ? (
        <p className="text-[15px] leading-6 text-slate-600">
          {total === 0
            ? "Every recorded patient has current insurance, or this organization has no patients."
            : `No patients without current insurance match “${query}”.`}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse text-left text-[15px] leading-6">
            <caption className="sr-only">Patients without current insurance</caption>
            <thead>
              <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  Patient
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  Program
                </th>
                <th scope="col" className="py-2.5 font-medium">
                  Verification
                </th>
              </tr>
            </thead>
            <tbody>
              {patients.map((patient) => (
                <tr key={patient.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-3.5 pr-4 align-middle">
                    <Link
                      href={`/patients/${patient.patientCode}`}
                      className="font-semibold text-[#0c2340] underline decoration-[#0c2340]/40 underline-offset-4 hover:decoration-[#0c2340]"
                    >
                      {patient.displayName}
                    </Link>
                    <p className="text-sm text-slate-500">{patient.patientCode}</p>
                  </td>
                  <td className="py-3.5 pr-4 align-middle text-slate-700">{patient.program}</td>
                  <td className="py-3.5 align-middle text-slate-600">
                    No current insurance to verify
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
