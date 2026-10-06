import { PA_LOW_UNITS_THRESHOLD } from "@/types/prior-authorization";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

export function PaUtilizationPanel({
  authorization,
}: {
  authorization: PriorAuthorizationCase;
}) {
  const { authorizedUnits, usedUnits, remainingUnits, lowUnits } = authorization.utilization;
  const show = authorizedUnits > 0;
  const usedPercent = show
    ? Math.min(100, Math.round((usedUnits / authorizedUnits) * 100))
    : 0;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">7. Utilization</h2>
      <p className="mt-1 text-sm text-slate-600">
        Remaining = Authorized − Used. Units are operational counts, not clinical
        necessity.
      </p>
      {!show ? (
        <p className="mt-4 text-[15px] text-slate-700">
          Utilization applies after an approval or partial approval records authorized
          units.
        </p>
      ) : (
        <>
          {lowUnits ? (
            <p
              className="mt-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-[15px] text-amber-950"
              role="status"
            >
              Low Units. Remaining units are {remainingUnits} (threshold ≤{" "}
              {PA_LOW_UNITS_THRESHOLD}, configurable later).
            </p>
          ) : null}
          <p className="mt-4 text-xl font-semibold text-slate-900">
            {usedUnits} of {authorizedUnits} units used
            <span className="font-medium text-slate-700"> — {remainingUnits} remaining</span>
          </p>
          <div
            className="mt-3 h-3 overflow-hidden rounded-full bg-slate-200"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={authorizedUnits}
            aria-valuenow={usedUnits}
            aria-label={`${usedUnits} of ${authorizedUnits} units used, ${remainingUnits} remaining`}
          >
            <div
              className="h-full rounded-full bg-[#0c2340]"
              style={{ width: `${usedPercent}%` }}
            />
          </div>
          <dl className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
              <dt className="text-xs tracking-wide text-slate-500 uppercase">
                Authorized units
              </dt>
              <dd className="mt-1 text-xl font-semibold text-slate-900">{authorizedUnits}</dd>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
              <dt className="text-xs tracking-wide text-slate-500 uppercase">Used units</dt>
              <dd className="mt-1 text-xl font-semibold text-slate-900">{usedUnits}</dd>
            </div>
            <div
              className={`rounded-lg border bg-slate-50 px-3 py-3 ${
                lowUnits
                  ? "border-amber-300 border-l-4 border-l-amber-500"
                  : "border-slate-200"
              }`}
            >
              <dt className="text-xs tracking-wide text-slate-500 uppercase">
                Remaining units
              </dt>
              <dd className="mt-1 text-xl font-semibold text-slate-900">{remainingUnits}</dd>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}
