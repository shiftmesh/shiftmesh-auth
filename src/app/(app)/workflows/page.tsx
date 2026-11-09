import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { loadWorkflowHealth } from "@/lib/workflow/read";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function WorkflowsPage() {
  const result = await loadWorkflowHealth();
  if (result.status === "unauthenticated") redirect("/login");
  if (result.status === "restricted") {
    return (
      <div className="mx-auto max-w-[90rem]">
        <PatientStatusPanel title="Workflow health is limited to administrators">
          Job claims, recovery, and cancellation stay with an administrator. This screen does not
          start a worker or submit a payer request.
        </PatientStatusPanel>
      </div>
    );
  }
  if (result.status !== "ok") {
    return (
      <div className="mx-auto max-w-[90rem]">
        <PatientStatusPanel title="Workflow health could not be read">
          An empty count is not shown when the job records cannot be read.
        </PatientStatusPanel>
      </div>
    );
  }
  const health = result.health;
  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Workflow health</h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
          Read-only counts for this organization. The execution identity is not activated and no
          worker is scheduled. A prepared packet is not payer approval or submission, and real payer
          operations stay disabled.
        </p>
      </header>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Count label="Pending" value={health.pending} />
        <Count label="Running" value={health.running} />
        <Count label="Retrying" value={health.retrying} />
        <Count label="Blocked" value={health.blocked} />
        <Count label="Completed" value={health.completed} />
        <Count label="Stalled" value={health.monitor.stalled} />
        <Count label="Review" value={health.monitor.needsReview} />
        <Count label="Exhausted" value={health.monitor.retryExhausted} />
        <Count label="Recoveries" value={health.monitor.recoveryEvents} />
        <Count label="Exceptions" value={health.monitor.exceptions.filter((item) => !item.resolved && item.staffAction).length} />
      </dl>
      <p className="text-sm text-slate-600">
        Synthetic completions: {health.monitor.syntheticCompletions}. These are not real payer
        authorizations. Persisted open exceptions: {health.persistedOpenExceptions}. An
        administrative closure is not verified evidence, and resumption does not authorize
        treatment.
      </p>
      <h2 className="text-lg font-semibold text-slate-900">Exception resumption</h2>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Count label="Awaiting evidence" value={health.resume.awaitingEvidence} />
        <Count label="Ready for reevaluation" value={health.resume.readyForReevaluation} />
        <Count label="Resumed" value={health.resume.resumed} />
        <Count label="Still blocked" value={health.resume.stillBlocked} />
        <Count label="Administratively closed" value={health.resume.administrativelyClosed} />
      </dl>
      <h2 className="text-lg font-semibold text-slate-900">Recovery</h2>
      <p className="text-sm text-slate-600">
        Administrator-entered facts are not payer-verified. Automated recovery applies only to
        transient technical failures. It does not approve treatment.
      </p>
      <p className="text-sm text-slate-600">
        The health sweep is not scheduled. It does not approve treatment.
      </p>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Count label="Recovered" value={health.recovery.recovered} />
        <Count label="Automated recoveries" value={health.recovery.automated} />
        <Count label="Blocked recoveries" value={health.recovery.blocked} />
        <Count label="Human required" value={health.recovery.humanRequired} />
      </dl>
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-slate-900">Execution outcomes</h2>
        {health.outcomes.length === 0 ? (
          <p className="mt-3 text-sm text-slate-700">No recorded execution outcomes.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {health.outcomes.map((outcome) => (
              <li key={outcome.outcomeCode} className="text-sm text-slate-800">
                {outcome.outcomeCode}: {outcome.count}
              </li>
            ))}
          </ul>
        )}
        <h2 className="mt-6 text-lg font-semibold text-slate-900">Blocked cases</h2>
        <p className="mt-2 text-sm text-slate-600">
          Worker activated: no. Worker scheduled: no. Real payer operations: disabled.
        </p>
        {health.attention.length === 0 ? (
          <p className="mt-4 text-sm text-slate-700">No failed or review jobs.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {health.attention.map((job) => (
              <li key={job.id} className="flex flex-wrap justify-between gap-3 py-2 text-sm">
                <span className="text-slate-800">{job.stage}</span>
                <span className="text-slate-600">{job.state}</span>
                <span className="font-mono text-xs text-slate-500">{job.failureCategory || "none"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className="mt-2 text-3xl font-semibold text-slate-900">{value}</dd>
    </div>
  );
}
