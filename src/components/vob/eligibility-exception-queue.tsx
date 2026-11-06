import Link from "next/link";
import type { EligibilityExceptionItem } from "@/lib/vob/automation/exceptions";

export function EligibilityExceptionQueue({ items }: { items: EligibilityExceptionItem[] }) {
  return (
    <section
      aria-label="Eligibility exceptions"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <h2 className="text-lg font-semibold text-slate-900">Eligibility exceptions</h2>
      <p className="mt-2 max-w-2xl text-[15px] leading-6 text-slate-600">
        These open cases need a person. Automation did not complete the verification,
        approve prior authorization, or authorize billing.
      </p>
      {items.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">No eligibility exceptions are waiting.</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-200">
          {items.map((item) => (
            <li key={item.vobCaseId} className="flex flex-col gap-1 py-3">
              {item.vobCode ? (
                <Link href={`/vob/${item.vobCode}`} className="font-medium text-slate-900">
                  {item.vobCode}
                </Link>
              ) : (
                <span className="font-medium text-slate-900">Open verification case</span>
              )}
              <span className="text-sm text-slate-600">{item.reason}</span>
              <time className="text-xs text-slate-500" dateTime={item.receivedAt}>
                {item.receivedAt}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
