import { dashboardWorkspace } from "@/data/dashboard";

export function DashboardHeader() {
  const { operatorName, operatorRole, lastUpdatedLabel, unreadNotifications } =
    dashboardWorkspace;
  const initials = operatorName
    .split(" ")
    .map((part) => part[0])
    .join("");

  return (
    <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-start lg:justify-between">
      <div>
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
          Operations
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Authorization Command Center
        </h1>
        <p className="mt-1 max-w-xl text-sm text-slate-600">
          Monitor benefits, prior authorizations, expirations, and cases requiring
          attention.
        </p>
        <p className="mt-2 text-xs text-slate-500">{lastUpdatedLabel}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <form role="search" className="min-w-[16rem] flex-1">
          <label htmlFor="command-center-search" className="sr-only">
            Search patients, cases, or payers
          </label>
          <input
            id="command-center-search"
            name="q"
            type="search"
            placeholder="Search patients, cases, or payers"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
          />
        </form>

        <button
          type="button"
          className="relative rounded-lg border border-slate-200 bg-white p-2 text-slate-700 shadow-sm"
          aria-label={`Notifications, ${unreadNotifications} unread`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0m6 0H9"
            />
          </svg>
          <span className="absolute -top-1 -right-1 inline-flex min-w-4 items-center justify-center rounded-full bg-red-700 px-1 text-[10px] font-semibold text-white">
            {unreadNotifications}
            <span className="sr-only"> unread</span>
          </span>
        </button>

        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-1.5 shadow-sm">
          <span
            aria-hidden="true"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#0c2340] text-xs font-semibold text-white"
          >
            {initials}
          </span>
          <div className="leading-tight">
            <p className="text-sm font-medium text-slate-900">{operatorName}</p>
            <p className="text-xs text-slate-500">{operatorRole}</p>
          </div>
        </div>
      </div>
    </header>
  );
}
