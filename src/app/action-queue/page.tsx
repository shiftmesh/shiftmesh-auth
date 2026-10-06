import { ActionQueueFilters } from "@/components/action-queue/action-queue-filters";
import { ActionQueueHeader } from "@/components/action-queue/action-queue-header";
import { ActionQueueSummary } from "@/components/action-queue/action-queue-summary";
import { ActionQueueTable } from "@/components/action-queue/action-queue-table";
import {
  listStaffActions,
  parseActionFilter,
  parseActionScope,
} from "@/data/action-queue";

export default async function ActionQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filter?: string; scope?: string }>;
}) {
  const { q, filter: filterParam, scope: scopeParam } = await searchParams;
  const filter = parseActionFilter(filterParam);
  const scope = parseActionScope(scopeParam);
  const actions = listStaffActions({ query: q, filter, scope });

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <ActionQueueHeader query={q} filter={filter} scope={scope} />
      <p className="text-sm text-slate-500">
        Fictional development data — no real patient information. Staff work the
        exceptions. The system monitors the population.
      </p>
      <ActionQueueSummary />
      <ActionQueueFilters active={filter} query={q} scope={scope} />
      <ActionQueueTable actions={actions} />
    </div>
  );
}
