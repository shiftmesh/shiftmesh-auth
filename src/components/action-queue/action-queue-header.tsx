import Link from "next/link";
import { actionQueueHref } from "@/data/action-queue";
import type { ActionQueueFilter, ActionQueueScope } from "@/types/action-queue";

type ActionQueueHeaderProps = {
  query?: string;
  filter: ActionQueueFilter;
  scope: ActionQueueScope;
};

export function ActionQueueHeader({ query, filter, scope }: ActionQueueHeaderProps) {
  return (
    <header className="flex flex-col gap-5 border-b border-slate-200 pb-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-3xl leading-tight font-semibold tracking-tight text-slate-900">
            Action Queue
          </h1>
          <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
            Prioritized work requiring staff attention across verification and
            authorization.
          </p>
          <p className="mt-3 text-sm text-slate-500">Last updated 3 min ago</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 shadow-sm"
          >
            Filter
          </button>
          <Link
            href={actionQueueHref({ query, filter, scope: "mine" })}
            className={
              scope === "mine"
                ? "rounded-lg bg-[#0c2340] px-3 py-2.5 text-sm font-medium text-white shadow-sm"
                : "rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 shadow-sm"
            }
          >
            My Actions
          </Link>
          <Link
            href={actionQueueHref({ query, filter, scope: "all" })}
            className={
              scope === "all"
                ? "rounded-lg bg-[#0c2340] px-3 py-2.5 text-sm font-medium text-white shadow-sm"
                : "rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 shadow-sm"
            }
          >
            All Actions
          </Link>
        </div>
      </div>
      <form
        role="search"
        action="/action-queue"
        className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm"
      >
        {filter !== "all" ? <input type="hidden" name="filter" value={filter} /> : null}
        {scope !== "all" ? <input type="hidden" name="scope" value={scope} /> : null}
        <label htmlFor="action-search" className="text-sm font-medium text-slate-800">
          Search action queue
        </label>
        <input
          id="action-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search by patient, patient ID, payer, service, owner, or action"
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
        />
      </form>
    </header>
  );
}
