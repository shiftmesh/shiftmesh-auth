import { riskLabel, StatusBadge } from "@/components/dashboard/status-badge";
import { PA_EXPIRATION_ALERTS } from "@/types/prior-authorization";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

const ALERT_CLASS = {
  none: "border-slate-200",
  upcoming: "border-slate-200 border-l-4 border-l-amber-400",
  high: "border-slate-200 border-l-4 border-l-amber-500",
  urgent: "border-slate-200 border-l-4 border-l-orange-500",
  critical: "border-slate-200 border-l-4 border-l-red-600",
} as const;

export function PaExpirationPanel({
  authorization,
}: {
  authorization: PriorAuthorizationCase;
}) {
  const alert = authorization.expirationAlert;
  const hasDate =
    authorization.expirationDate !== "—" && authorization.expirationDate !== "Pending";

  return (
    <section className={`rounded-xl border bg-white p-6 shadow-sm ${ALERT_CLASS[alert]}`}>
      <h2 className="text-base font-semibold text-slate-900">Expiration</h2>
      <p className="mt-1 text-sm text-slate-600">
        Operational alerts (configurable later): {PA_EXPIRATION_ALERTS.upcomingDays} days
        upcoming · {PA_EXPIRATION_ALERTS.highDays} days high ·{" "}
        {PA_EXPIRATION_ALERTS.urgentDays} days urgent · expired critical. These are not
        clinical decisions.
      </p>
      <p className="mt-4 text-2xl font-semibold text-slate-900">
        {hasDate ? authorization.expirationDate : "No expiration on file"}
      </p>
      {alert !== "none" ? (
        <p className="mt-3">
          <StatusBadge label={riskLabel(alert)} variant={alert} />
          <span className="ml-2 text-sm text-slate-700">
            {alert === "critical"
              ? "Expired"
              : alert === "urgent"
                ? "Expires within 3 days"
                : alert === "high"
                  ? "Expires within 7 days"
                  : "Expires within 14 days"}
          </span>
        </p>
      ) : null}
    </section>
  );
}
