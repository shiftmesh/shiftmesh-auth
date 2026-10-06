import { SectionCard } from "@/components/dashboard/section-card";
import type { PipelineStage } from "@/types/dashboard";

export function AuthorizationPipeline({ stages }: { stages: PipelineStage[] }) {
  return (
    <SectionCard
      title="Authorization Pipeline"
      subtitle="Population moving through VOB and prior authorization."
    >
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        {stages.map((stage, index) => (
          <li key={stage.id} className="relative">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
              <p className="text-xs font-medium text-slate-500">
                {index + 1}. {stage.label}
              </p>
              <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
                {stage.count}
              </p>
            </div>
            {index < stages.length - 1 ? (
              <p className="mt-1 text-center text-xs text-slate-400 lg:absolute lg:-right-2 lg:top-6 lg:mt-0">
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
