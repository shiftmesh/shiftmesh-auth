import Link from "next/link";
import { startVobVerification } from "@/lib/vob/start-action";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { OperationalBadge } from "@/components/patients/operational-badge";
import {
  formatCoverageDate,
  formatEligibilityStatus,
  NOT_RECORDED,
  type EligibilityStatus,
} from "@/lib/patients/coverage";
import {
  formatCoverageRank,
  formatOptionalText,
  formatQueueStatus,
  formatRequirementAnswer,
  formatVobPriority,
  policyQueueStatus,
  type VobQueuePolicy,
  type VobQueueStatus,
} from "@/lib/vob/model";

function eligibilityTone(status: EligibilityStatus) {
  if (status === "active") {
    return "positive" as const;
  }
  if (status === "inactive") {
    return "negative" as const;
  }
  if (status === "unable_to_verify") {
    return "attention" as const;
  }
  return "warning" as const;
}

function queueTone(status: VobQueueStatus) {
  if (status === "verified") {
    return "positive" as const;
  }
  if (status === "in_progress") {
    return "attention" as const;
  }
  if (status === "needs_review") {
    return "warning" as const;
  }
  if (status === "unable_to_verify") {
    return "negative" as const;
  }
  return "neutral" as const;
}

function requirementTone(answer: "yes" | "no" | "unknown") {
  if (answer === "yes") {
    return "attention" as const;
  }
  if (answer === "unknown") {
    return "warning" as const;
  }
  return "positive" as const;
}

export function VobWorkQueue({
  policies,
  totalPolicies,
  filtered,
}: {
  policies: VobQueuePolicy[];
  totalPolicies: number;
  filtered: boolean;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-md">
      <header className="mb-5">
        <h2 className="text-lg font-semibold text-slate-900">VOB Work Queue</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          One row per current policy. Primary and secondary coverage are separate rows,
          so a patient with two policies is not counted twice in the patient total.
        </p>
        {filtered ? (
          <p className="mt-2 text-sm text-slate-600">
            Showing {policies.length} of {totalPolicies} current policies. Summary counts
            include the full organization queue.
          </p>
        ) : (
          <p className="mt-2 text-sm text-slate-600">
            {totalPolicies} current {totalPolicies === 1 ? "policy" : "policies"}.
          </p>
        )}
      </header>
      {policies.length === 0 ? (
        <p className="text-[15px] leading-6 text-slate-600">
          {totalPolicies === 0
            ? "No current primary or secondary policies are recorded for this organization."
            : "No current policies match this search or filter."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[78rem] border-collapse text-left text-[15px] leading-6">
            <caption className="sr-only">
              Current insurance policies and their verification cases
            </caption>
            <thead>
              <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Priority
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Patient
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Program
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Coverage
                </th>
                <th scope="col" className="min-w-[11rem] py-2.5 pr-4 font-medium whitespace-nowrap">
                  Payer
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Insurance eligibility
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  VOB status
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  PA requirement
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Owner
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Due
                </th>
                <th scope="col" className="py-2.5 font-medium whitespace-nowrap">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {policies.map((policy) => {
                const status = policyQueueStatus(policy);
                const vobCase = policy.vobCase;
                return (
                  <tr
                    key={policy.coverage.id}
                    className="border-b border-slate-100 last:border-0 hover:bg-slate-50/80"
                  >
                    <td className="py-3.5 pr-4 align-middle">
                      {vobCase ? (
                        <StatusBadge
                          label={formatVobPriority(vobCase.priority)}
                          variant={vobCase.priority}
                        />
                      ) : (
                        <span className="text-slate-600">{NOT_RECORDED}</span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 align-middle">
                      <Link
                        href={`/patients/${policy.patient.patientCode}`}
                        className="font-semibold text-[#0c2340] underline decoration-[#0c2340]/40 underline-offset-4 hover:decoration-[#0c2340]"
                      >
                        {policy.patient.displayName}
                      </Link>
                      <p className="text-sm text-slate-500">{policy.patient.patientCode}</p>
                    </td>
                    <td className="py-3.5 pr-4 align-middle text-slate-700">
                      {policy.patient.program}
                    </td>
                    <td className="py-3.5 pr-4 align-middle text-slate-700">
                      {formatCoverageRank(policy.coverage.coverageRank)}
                    </td>
                    <td className="py-3.5 pr-4 align-middle text-slate-700">
                      {policy.coverage.payerName}
                    </td>
                    <td className="py-3.5 pr-4 align-middle">
                      <OperationalBadge
                        label={formatEligibilityStatus(policy.coverage.eligibilityStatus)}
                        tone={eligibilityTone(policy.coverage.eligibilityStatus)}
                      />
                    </td>
                    <td className="py-3.5 pr-4 align-middle">
                      <OperationalBadge label={formatQueueStatus(status)} tone={queueTone(status)} />
                      {vobCase ? (
                        <p className="mt-1 text-sm text-slate-500">{vobCase.vobCode}</p>
                      ) : null}
                    </td>
                    <td className="py-3.5 pr-4 align-middle">
                      {vobCase ? (
                        <OperationalBadge
                          label={formatRequirementAnswer(vobCase.paRequirement)}
                          tone={requirementTone(vobCase.paRequirement)}
                        />
                      ) : (
                        <span className="text-slate-600">{NOT_RECORDED}</span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 align-middle text-slate-700">
                      {formatOptionalText(vobCase?.ownerName ?? null)}
                    </td>
                    <td className="py-3.5 pr-4 align-middle text-slate-700">
                      {vobCase?.dueOn ? formatCoverageDate(vobCase.dueOn) : NOT_RECORDED}
                    </td>
                    <td className="py-3.5 align-middle">
                      {vobCase ? (
                        <Link
                          href={`/vob/${vobCase.vobCode}`}
                          className="inline-flex rounded-md bg-[#0c2340] px-3 py-1.5 text-sm font-medium whitespace-nowrap text-white hover:bg-[#16365c]"
                        >
                          Open VOB
                        </Link>
                      ) : (
                        <form action={startVobVerification}>
                          <input type="hidden" name="coverageId" value={policy.coverage.id} />
                          <button type="submit" className="inline-flex rounded-md bg-[#0c2340] px-3 py-1.5 text-sm font-medium whitespace-nowrap text-white hover:bg-[#16365c]">
                            Start Verification
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
