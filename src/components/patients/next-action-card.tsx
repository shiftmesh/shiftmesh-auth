import { StatusBadge, priorityLabel } from "@/components/dashboard/status-badge";
import { nextActionEmphasis } from "@/lib/authorization-display";
import type { NextRequiredAction } from "@/types/patient";

export function NextActionCard({
  action,
  lastPayerFollowUp,
}: {
  action: NextRequiredAction;
  lastPayerFollowUp?: string;
}) {
  const emphasis = nextActionEmphasis(action);
  const dueClass =
    emphasis === "critical"
      ? "text-red-800"
      : emphasis === "urgent"
        ? "text-orange-800"
        : "text-slate-900";
  const columns = lastPayerFollowUp ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3";

  return (
    <section className="rounded-xl border border-slate-200 border-l-4 border-l-[#0c2340] bg-white p-6 shadow-md">
      <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
        What needs to happen next
      </p>
      <h2 className="mt-1 text-xl font-semibold text-slate-900">Next Required Action</h2>
      <p className="mt-3 text-xl leading-8 text-slate-900">{action.summary}</p>
      <dl className={`mt-5 grid gap-4 border-t border-slate-100 pt-4 ${columns}`}>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Priority</dt>
          <dd className="mt-1.5">
            <StatusBadge label={priorityLabel(action.priority)} variant={action.priority} />
          </dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Owner</dt>
          <dd className="mt-1.5 text-base font-semibold text-slate-900">{action.owner}</dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Due date</dt>
          <dd className={`mt-1.5 text-base font-semibold ${dueClass}`}>{action.dueDate}</dd>
        </div>
        {lastPayerFollowUp ? (
          <div>
            <dt className="text-xs tracking-wide text-slate-500 uppercase">
              Last payer follow-up
            </dt>
            <dd className="mt-1.5 text-base font-semibold text-slate-900">
              {lastPayerFollowUp}
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
