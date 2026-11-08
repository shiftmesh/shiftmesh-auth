"use client";

import { useActionState } from "react";
import {
  processSimulatedDecisionAction,
  type SimulatedDecisionActionResult,
} from "@/lib/prior-authorization/simulated-decision/action";
import { REQUEST_LOCAL_DEDUPLICATION_NOTICE } from "@/lib/prior-authorization/simulated-decision/notices";

export function SimulatedDecisionForm() {
  const [state, action, pending] = useActionState<SimulatedDecisionActionResult | null, FormData>(
    processSimulatedDecisionAction,
    null,
  );
  return (
    <form action={action} className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Case code" name="caseCode" />
        <Field label="Response identifier" name="responseId" />
        <Field label="Sequence" name="sequence" />
        <Field label="Received at" name="receivedAt" />
        <Field label="Provenance reference" name="reference" />
        <label className="flex flex-col gap-1 text-sm text-slate-700">
          Outcome
          <select name="outcome" className="rounded-md border border-slate-300 px-3 py-2" defaultValue="approved">
            <option value="approved">Approved</option>
            <option value="denied">Denied</option>
            <option value="pending">Pending</option>
            <option value="additional_information">Additional information</option>
            <option value="unknown">Unknown</option>
          </select>
        </label>
        <Field label="Service" name="serviceName" />
        <Field label="Procedure code" name="procedureCode" />
        <Field label="Effective date" name="effectiveOn" />
        <Field label="Expiration date" name="expirationOn" />
        <Field label="Approved units" name="approvedUnits" />
      </div>
      <button
        type="submit"
        disabled={pending}
        className="w-fit rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white"
      >
        Process fictional response
      </button>
      {state ? <SimulatedDecisionResult state={state} /> : null}
    </form>
  );
}

function Field({ label, name }: { label: string; name: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm text-slate-700">
      {label}
      <input name={name} className="rounded-md border border-slate-300 px-3 py-2" />
    </label>
  );
}

function SimulatedDecisionResult({ state }: { state: SimulatedDecisionActionResult }) {
  if (state.status !== "ok") {
    return (
      <p className="text-sm text-slate-700" role="status">
        {state.status === "not-found"
          ? "That case was not found in this organization."
          : state.status === "restricted"
            ? "Scheduler membership cannot process simulated payer responses."
            : "The simulated response could not be processed."}
      </p>
    );
  }
  const decision = state.decisions[0];
  return (
    <section aria-label="Simulated decision result" className="rounded-xl border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold text-slate-900">Simulated decision</h2>
      <p className="mt-2 text-sm leading-6 text-slate-700">
        Stored authorization status remains {state.storedAuthorizationLabel}. A simulated decision
        does not change that status, authorize treatment, authorize billing, or submit a real payer
        request. {REQUEST_LOCAL_DEDUPLICATION_NOTICE}
      </p>
      {decision ? (
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <Item label="Outcome" value={decision.outcome} />
          <Item
            label="Disposition"
            value={decision.disposition === "replay" ? "Duplicate in this request" : decision.disposition}
          />
          <Item label="Service" value={decision.serviceName ?? "Not supplied"} />
          <Item label="Procedure code" value={decision.procedureCode ?? "Not supplied"} />
          <Item label="Effective" value={decision.effectiveOn ?? "Not supplied"} />
          <Item label="Expires" value={decision.expirationOn ?? "Not supplied"} />
          <Item label="Approved units" value={decision.approvedUnits === null ? "Not supplied" : String(decision.approvedUnits)} />
          <Item label="Model" value={`${decision.adapterId} ${decision.modelVersion}`} />
        </dl>
      ) : (
        <p className="mt-4 text-sm text-slate-700">No simulated decision was accepted.</p>
      )}
      {state.quarantined.length > 0 ? (
        <ul className="mt-4 list-disc pl-5 text-sm text-slate-700">
          {state.quarantined.map((item) => (
            <li key={`${item.reason}-${item.responseId ?? "none"}`}>{item.explanation}</li>
          ))}
        </ul>
      ) : null}
      {state.exceptions.length > 0 ? (
        <div className="mt-4">
          <h3 className="text-sm font-semibold text-slate-900">Action queue exception</h3>
          <ul className="mt-2 divide-y divide-slate-200">
            {state.exceptions.map((item) => (
              <li key={item.issueKey} className="py-2 text-sm text-slate-700">
                {item.caseCode} · {item.explanation}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className="mt-1 text-sm text-slate-900">{value}</dd>
    </div>
  );
}
