import { SectionCard } from "@/components/dashboard/section-card";
import type { ActivityKind, DashboardActivity } from "@/types/dashboard";

const KIND_LABEL: Record<ActivityKind, string> = {
  authorization_approved: "Authorization approved",
  vob_completed: "VOB completed",
  additional_documentation: "Additional documentation requested",
  nearing_expiration: "Authorization nearing expiration",
};

export function RecentActivity({ items }: { items: DashboardActivity[] }) {
  return (
    <SectionCard title="Recent Activity" subtitle="Latest fictional workflow events.">
      <ol className="space-y-3.5">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3.5 last:border-0 last:pb-0"
          >
            <div>
              <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                {KIND_LABEL[item.kind]}
              </p>
              <p className="mt-1 text-[15px] text-slate-800">{item.summary}</p>
            </div>
            <time className="shrink-0 text-sm text-slate-500">
              {item.timestampLabel}
            </time>
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}
