import { VOB_STAGES, type VobStageId } from "@/types/vob-workspace";

export function VobProgress({ currentStage }: { currentStage: VobStageId }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">VOB workflow</h2>
      <p className="mt-1 text-sm text-slate-600">
        One verification workspace. Staff advance the same case through each stage.
      </p>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
        {VOB_STAGES.map((stage) => {
          const current = stage.id === currentStage;
          const complete = stage.id < currentStage;
          return (
            <li
              key={stage.id}
              className={
                current
                  ? "rounded-lg bg-[#0c2340] px-3 py-3 text-white"
                  : "rounded-lg border border-slate-200 bg-slate-50 px-3 py-3"
              }
            >
              <p
                className={
                  current
                    ? "text-xs font-medium text-slate-300"
                    : "text-xs font-medium text-slate-500"
                }
              >
                {complete ? "Complete" : current ? "Current" : "Upcoming"}
              </p>
              <p
                className={`mt-1 text-sm font-semibold ${current ? "text-white" : "text-slate-900"}`}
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
