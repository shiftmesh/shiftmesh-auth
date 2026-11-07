import type { PacketDraft } from "@/lib/prior-authorization/packet/types";
import { staffPacketExceptions } from "@/lib/prior-authorization/packet/prepare";

const DISPOSITION_LABEL = {
  submission_ready: "Draft ready",
  not_required: "Not required",
  blocked: "Blocked",
  unavailable: "Unavailable",
} as const;

export function PaPacketExceptions({ drafts }: { drafts: readonly PacketDraft[] }) {
  const exceptions = staffPacketExceptions(drafts);
  return (
    <section
      aria-label="Packet exceptions"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <h2 className="text-lg font-semibold text-slate-900">Packet exceptions</h2>
      <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
        Packet drafts combine verified case facts, eligibility status, and simulated rules.
        A draft is not sent to a payer, is not an approval, and does not authorize billing.
        Incomplete, conflicting, outdated, or unverified facts stay blocked.
      </p>
      {exceptions.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">No packet exceptions are waiting.</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-200">
          {exceptions.map((item) => (
            <li key={item.caseCode} className="py-3">
              <p className="font-medium text-slate-900">
                {item.caseCode} · {DISPOSITION_LABEL[item.disposition]}
                {item.exception ? ` · ${item.exception}` : ""}
              </p>
              <p className="mt-1 text-sm text-slate-600">{item.reason}</p>
              {item.missingItemCodes.length > 0 ? (
                <p className="mt-1 text-sm text-slate-600">
                  Awaiting clinical review: {item.missingItemCodes.join(", ")}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
