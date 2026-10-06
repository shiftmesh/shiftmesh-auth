import Link from "next/link";
import { actionQueueHref } from "@/data/action-queue";
import type { ActionQueueFilter, ActionQueueScope } from "@/types/action-queue";

const FILTERS: { id: ActionQueueFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "critical", label: "Critical" },
  { id: "overdue", label: "Overdue" },
  { id: "today", label: "Due Today" },
  { id: "vob", label: "VOB" },
  { id: "authorization", label: "Prior Authorization" },
  { id: "unassigned", label: "Unassigned" },
];

function hrefFor(filter: ActionQueueFilter, query?: string, scope?: ActionQueueScope) {
  return actionQueueHref({ query, filter, scope });
}

export function ActionQueueFilters({
  active,
  query,
  scope,
}: {
  active: ActionQueueFilter;
  query?: string;
  scope: ActionQueueScope;
}) {
  return (
    <nav aria-label="Quick filters" className="flex flex-wrap gap-2">
      {FILTERS.map((filter) => {
        const selected = filter.id === active;
        return (
          <Link
            key={filter.id}
            href={hrefFor(filter.id, query, scope)}
            aria-current={selected ? "page" : undefined}
            className={
              selected
                ? "rounded-full bg-[#0c2340] px-3 py-1.5 text-sm font-medium text-white"
                : "rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
            }
          >
            {filter.label}
          </Link>
        );
      })}
    </nav>
  );
}
