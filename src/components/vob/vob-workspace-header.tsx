import Link from "next/link";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { OperationalBadge } from "@/components/patients/operational-badge";
import {
  formatCoverageRank,
  formatQueueStatus,
  formatVobPriority,
  type VobQueueStatus,
  type VobWorkspace,
} from "@/lib/vob/model";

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

export function VobWorkspaceHeader({ workspace }: { workspace: VobWorkspace }) {
  const { patient, coverage, vobCase } = workspace;

  return (
    <header className="border-b border-slate-200 pb-5">
      <div className="mb-3 flex flex-wrap gap-4 text-sm font-medium">
        <Link href="/vob" className="text-[#0c2340] underline-offset-2 hover:underline">
          Back to VOB Queue
        </Link>
        <Link
          href={`/patients/${patient.patientCode}`}
          className="text-[#0c2340] underline-offset-2 hover:underline"
        >
          View Patient Profile
        </Link>
      </div>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-sm font-medium text-slate-500">{vobCase.vobCode}</p>
          <h1 className="mt-1 text-3xl leading-tight font-semibold tracking-tight text-slate-900">
            {patient.displayName}
          </h1>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
            <div>
              <dt className="text-xs tracking-wide text-slate-500 uppercase">Patient code</dt>
              <dd className="font-medium text-slate-900">{patient.patientCode}</dd>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-slate-500 uppercase">Program</dt>
              <dd className="font-medium text-slate-900">{patient.program}</dd>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-slate-500 uppercase">Coverage</dt>
              <dd className="font-medium text-slate-900">
                {formatCoverageRank(coverage.coverageRank)}
              </dd>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-slate-500 uppercase">Payer</dt>
              <dd className="font-medium text-slate-900">{coverage.payerName}</dd>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-slate-500 uppercase">Priority</dt>
              <dd className="mt-1">
                <StatusBadge
                  label={formatVobPriority(vobCase.priority)}
                  variant={vobCase.priority}
                />
              </dd>
            </div>
          </dl>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
          <p className="text-xs tracking-wide text-slate-500 uppercase">VOB status</p>
          <p className="mt-1">
            <OperationalBadge
              label={formatQueueStatus(vobCase.queueStatus)}
              tone={queueTone(vobCase.queueStatus)}
            />
          </p>
        </div>
      </div>
    </header>
  );
}
