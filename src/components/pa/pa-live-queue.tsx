import Link from "next/link";
import { OperationalBadge } from "@/components/patients/operational-badge";
import {
  approvedUnitsLabel,
  decisionLabel,
  queueStatusLabel,
  recordedDateLabel,
  requirementLabel,
  unitsLabel,
  type PaQueueCase,
} from "@/lib/prior-authorization/model";

export function PaLiveQueue({
  rows,
  organizationEmpty,
}: {
  rows: PaQueueCase[];
  organizationEmpty: boolean;
}) {
  if (rows.length === 0) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">
          {organizationEmpty ? "No prior authorization cases" : "No matching prior authorization cases"}
        </h2>
        <p className="mt-2 max-w-2xl text-[15px] leading-6 text-slate-600">
          {organizationEmpty
            ? "This organization has no prior authorization cases. An empty queue is not an approval and does not authorize billing."
            : "No stored cases match this search. Clearing the search shows the organization queue again."}
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <header className="mb-5">
        <h2 className="text-lg font-semibold text-slate-900">Prior authorization cases</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Authorization status, workflow stage, and the payer decision stay separate. A missing
          or placeholder decision is not an approval.
        </p>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[72rem] border-collapse text-left text-[15px] leading-6">
          <caption className="sr-only">Organization prior authorization cases</caption>
          <thead>
            <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
              <th scope="col" className="py-2.5 pr-4 font-medium">Case</th>
              <th scope="col" className="py-2.5 pr-4 font-medium">Patient</th>
              <th scope="col" className="py-2.5 pr-4 font-medium">Service</th>
              <th scope="col" className="py-2.5 pr-4 font-medium">Stage</th>
              <th scope="col" className="py-2.5 pr-4 font-medium">Requirement</th>
              <th scope="col" className="py-2.5 pr-4 font-medium">Status</th>
              <th scope="col" className="py-2.5 pr-4 font-medium">Decision</th>
              <th scope="col" className="py-2.5 pr-4 font-medium">Due</th>
              <th scope="col" className="py-2.5 pr-4 font-medium">Effective</th>
              <th scope="col" className="py-2.5 pr-4 font-medium">Expires</th>
              <th scope="col" className="py-2.5 pr-4 font-medium">Approved units</th>
              <th scope="col" className="py-2.5 font-medium">Used units</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((authorization) => (
              <tr key={authorization.id} className="border-b border-slate-100 last:border-0">
                <td className="py-3.5 pr-4 align-middle">
                  <Link
                    href={`/prior-authorizations/${authorization.caseCode}`}
                    className="font-semibold text-[#0c2340] underline decoration-[#0c2340]/40 underline-offset-4"
                  >
                    {authorization.caseCode}
                  </Link>
                </td>
                <td className="py-3.5 pr-4 align-middle">
                  <Link
                    href={`/patients/${authorization.patientCode}`}
                    className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-4"
                  >
                    {authorization.patientName}
                  </Link>
                  <p className="text-sm text-slate-500">{authorization.patientCode}</p>
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">{authorization.serviceName}</td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {authorization.stage}. {authorization.stageLabel}
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {requirementLabel(authorization.requirement)}
                </td>
                <td className="py-3.5 pr-4 align-middle">
                  <OperationalBadge label={queueStatusLabel(authorization.queueStatus)} tone="neutral" />
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {decisionLabel(authorization.decision)}
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {recordedDateLabel(authorization.dueOn)}
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {recordedDateLabel(authorization.decision?.effectiveOn ?? null)}
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {recordedDateLabel(authorization.decision?.expirationOn ?? null)}
                </td>
                <td className="py-3.5 pr-4 align-middle tabular-nums text-slate-800">
                  {approvedUnitsLabel(authorization.decision)}
                </td>
                <td className="py-3.5 align-middle tabular-nums text-slate-800">
                  {unitsLabel(authorization.usedUnits)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
