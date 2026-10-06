import { StatusBadge, priorityLabel } from "@/components/dashboard/status-badge";
import type { NextRequiredAction } from "@/types/patient";

export function NextActionCard({ action }: { action: NextRequiredAction }) {
  return (
    <section className="rounded-xl border border-slate-200 border-l-4 border-l-[#0c2340] bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">Next Required Action</h2>
      <p className="mt-3 text-[17px] leading-7 text-slate-800">{action.summary}</p>
      <dl className="mt-4 grid gap-3 sm:grid-cols-3">
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Priority</dt>
          <dd className="mt-1">
            <StatusBadge label={priorityLabel(action.priority)} variant={action.priority} />
          </dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Owner</dt>
          <dd className="mt-1 text-[15px] font-medium text-slate-900">{action.owner}</dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Due date</dt>
          <dd className="mt-1 text-[15px] font-medium text-slate-900">{action.dueDate}</dd>
        </div>
      </dl>
    </section>
  );
}
