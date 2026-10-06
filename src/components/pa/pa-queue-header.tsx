type PaQueueHeaderProps = {
  query?: string;
};

export function PaQueueHeader({ query }: PaQueueHeaderProps) {
  return (
    <header className="flex flex-col gap-5 border-b border-slate-200 pb-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-3xl leading-tight font-semibold tracking-tight text-slate-900">
            Prior Authorizations
          </h1>
          <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
            Track documentation, submissions, payer decisions, and authorization
            utilization.
          </p>
          <p className="mt-3 text-sm text-slate-500">Last updated 5 min ago</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 shadow-sm"
          >
            Filter
          </button>
          <button
            type="button"
            className="rounded-lg bg-[#0c2340] px-3 py-2.5 text-sm font-medium text-white shadow-sm"
          >
            New Authorization
          </button>
        </div>
      </div>
      <form
        role="search"
        action="/prior-authorizations"
        className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm"
      >
        <label htmlFor="pa-search" className="text-sm font-medium text-slate-800">
          Search authorization queue
        </label>
        <input
          id="pa-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search by patient, patient ID, payer, authorization number, or service"
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
        />
      </form>
    </header>
  );
}
