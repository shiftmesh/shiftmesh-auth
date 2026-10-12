import Link from "next/link";
import {
  VOB_PRIORITIES,
  VOB_QUEUE_STATUSES,
  formatQueueStatus,
  formatVobPriority,
  type VobPriority,
  type VobQueueStatus,
} from "@/lib/vob/model";

type VobQueueHeaderProps = {
  query: string;
  status: VobQueueStatus | null;
  priority: VobPriority | null;
};

export function VobQueueHeader({ query, status, priority }: VobQueueHeaderProps) {
  return (
    <header className="flex flex-col gap-5 border-b border-slate-200 pb-6">
      <div>
        <h1 className="text-3xl leading-tight font-semibold tracking-tight text-slate-900">
          Verification of Benefits
        </h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
          Current primary and secondary policies for this organization. A policy without
          a verification case stays Not Started.
        </p>
      </div>
      <form
        role="search"
        action="/vob"
        className="rounded-xl border border-slate-200 bg-white px-4 py-4 shadow-sm"
      >
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(12rem,0.8fr)_minmax(12rem,0.8fr)_auto] lg:items-end">
          <div>
            <label htmlFor="vob-search" className="text-sm font-medium text-slate-800">
              Search
            </label>
            <input
              id="vob-search"
              name="q"
              type="search"
              defaultValue={query}
              placeholder="Patient, code, program, payer, or VOB code"
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
            />
          </div>
          <div>
            <label htmlFor="vob-status" className="text-sm font-medium text-slate-800">
              VOB status
            </label>
            <select
              id="vob-status"
              name="status"
              defaultValue={status ?? ""}
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base text-slate-900 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
            >
              <option value="">All statuses</option>
              {VOB_QUEUE_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {formatQueueStatus(value)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="vob-priority" className="text-sm font-medium text-slate-800">
              Priority
            </label>
            <select
              id="vob-priority"
              name="priority"
              defaultValue={priority ?? ""}
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base text-slate-900 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
            >
              <option value="">All priorities</option>
              {VOB_PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {formatVobPriority(value)}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[#0c2340] px-4 py-3 text-sm font-medium text-white"
          >
            Apply
          </button>
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-500">
          Status includes policies with no case as Not Started. Priority applies only to
          policies that already have a case. Summary counts stay on the full queue.
        </p>
        {query || status || priority ? (
          <p className="mt-2 text-sm">
            <Link href="/vob" className="font-medium text-[#0c2340] underline-offset-2 hover:underline">
              Clear filters
            </Link>
          </p>
        ) : null}
      </form>
    </header>
  );
}
