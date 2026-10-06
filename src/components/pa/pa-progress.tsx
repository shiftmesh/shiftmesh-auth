import { PA_STAGES } from "@/types/prior-authorization";
import { paStageState } from "@/data/prior-authorizations";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

export function PaProgress({ authorization }: { authorization: PriorAuthorizationCase }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">Authorization workflow</h2>
      <p className="mt-1 text-sm text-slate-600">
        One authorization case. Future stages are not marked complete until staff reach
        them.
      </p>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {PA_STAGES.map((stage) => {
          const state = paStageState(stage.id, authorization);
          const current = state === "current";
          const blocked = state === "blocked";
          return (
            <li
              key={stage.id}
              className={
                current
                  ? "rounded-lg bg-[#0c2340] px-3 py-3 text-white"
                  : blocked
                    ? "rounded-lg border border-red-200 bg-red-50 px-3 py-3"
                    : "rounded-lg border border-slate-200 bg-slate-50 px-3 py-3"
              }
            >
              <p
                className={
                  current
                    ? "text-xs font-medium text-slate-300"
                    : blocked
                      ? "text-xs font-medium text-red-800"
                      : "text-xs font-medium text-slate-500"
                }
              >
                {state === "complete"
                  ? "Complete"
                  : current
                    ? "Current"
                    : blocked
                      ? "Blocked"
                      : "Upcoming"}
              </p>
              <p
                className={`mt-1 text-sm font-semibold ${
                  current ? "text-white" : blocked ? "text-red-950" : "text-slate-900"
                }`}
              >
                {stage.id}. {stage.label}
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
