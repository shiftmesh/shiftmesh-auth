import { SectionCard } from "@/components/dashboard/section-card";
import type { PipelineStage } from "@/types/dashboard";

export function AuthorizationPipeline({ stages }: { stages: PipelineStage[] }) {
  return (
    <SectionCard
      title="Authorization Pipeline"
      subtitle="Population moving through VOB and prior authorization."
    >
      <ol className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {stages.map((stage, index) => (
          <li key={stage.id} className="relative min-w-0">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3.5">
              <p className="text-xs leading-4 font-medium text-slate-500">
                {index + 1}. {stage.label}
              </p>
              <p className="mt-2 text-3xl font-semibold text-slate-900 tabular-nums">
                {stage.count}
              </p>
            </div>
            {index < stages.length - 1 ? (
              <p className="mt-1 hidden text-center text-sm text-slate-400 xl:absolute xl:-right-2 xl:top-7 xl:mt-0 xl:block">
                <span aria-hidden="true">→</span>
                <span className="sr-only">then</span>
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}
