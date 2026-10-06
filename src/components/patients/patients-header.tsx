type PatientsHeaderProps = {
  query?: string;
};

export function PatientsHeader({ query }: PatientsHeaderProps) {
  return (
    <header className="flex flex-col gap-5 border-b border-slate-200 pb-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-3xl leading-tight font-semibold tracking-tight text-slate-900">
            Patients
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-6 text-slate-600">
            Monitor patient insurance, VOB, and authorization status.
          </p>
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
            Add Patient
          </button>
        </div>
      </div>
      <form
        role="search"
        action="/patients"
        className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm"
      >
        <label htmlFor="patient-search" className="text-sm font-medium text-slate-800">
          Search patients
        </label>
        <input
          id="patient-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search by name, ID, program, or payer"
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
        />
        <p className="mt-2 text-xs text-slate-500">
          Search is ready for a 1,000+ patient roster. Results currently use fictional
          demo records only.
        </p>
      </form>
    </header>
  );
}
