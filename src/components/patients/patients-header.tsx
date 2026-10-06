type PatientsHeaderProps = {
  query?: string;
};

export function PatientsHeader({ query }: PatientsHeaderProps) {
  return (
    <header className="flex flex-col gap-6 border-b border-slate-200 pb-6 lg:flex-row lg:items-start lg:justify-between">
      <div>
        <h1 className="text-3xl leading-tight font-semibold tracking-tight text-slate-900">
          Patients
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] leading-6 text-slate-600">
          Monitor patient insurance, VOB, and authorization status.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <form role="search" action="/patients" className="w-full min-w-[14rem] sm:w-72">
          <label htmlFor="patient-search" className="sr-only">
            Search patients
          </label>
          <input
            id="patient-search"
            name="q"
            type="search"
            defaultValue={query}
            placeholder="Search patients"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[15px] text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
          />
        </form>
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
          Add Patient
        </button>
      </div>
    </header>
  );
}
