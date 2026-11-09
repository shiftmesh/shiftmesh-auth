import {
  assignIncidentOwnerAction,
  attestControlAction,
  authorizeMaintenanceAction,
  recordRetentionAction,
} from "@/lib/security/action";
import { ORGANIZATIONAL_CONTROLS, type SecurityReport } from "@/lib/security/governance";

const CONTROL_LABELS: Record<string, string> = {
  access_controls: "Access controls",
  audit_controls: "Audit controls",
  transmission_safeguards: "Transmission safeguards",
  incident_response_framework: "Incident-response framework",
  data_retention: "Data retention",
  business_associate_agreement: "Business associate agreement",
  security_risk_analysis: "Security risk analysis",
  workforce_training: "Workforce training",
  breach_assessment_procedure: "Breach assessment",
  vendor_oversight: "Vendor oversight",
  backup_disaster_recovery: "Backup and disaster recovery",
  storage_safeguards: "Storage safeguards",
};

export function ReadinessView({
  report,
  administrators,
}: {
  report: SecurityReport;
  administrators: readonly { memberId: string }[];
}) {
  return (
    <div className="flex flex-col gap-8">
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-slate-900">Readiness</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          This assessment does not claim HIPAA certification or compliance. Real payer operations
          stay disabled. Governance items stay off the treatment action queue.
        </p>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <Fact label="HIPAA certification claimed" value="No" />
          <Fact label="Real payer operations" value={report.realPayerOperationsEnabled ? "Enabled" : "Disabled"} />
          <Fact label="Patient notification" value="Not automatic" />
          <Fact label="Regulator notification" value="Not automatic" />
        </dl>
        <ul className="mt-4 divide-y divide-slate-100">
          {report.controls.map((control) => (
            <li key={control.key} className="flex items-center justify-between gap-4 py-2 text-sm">
              <span className="text-slate-800">{CONTROL_LABELS[control.key] ?? control.key}</span>
              <span className="text-slate-600">{control.status === "implemented" ? "Implemented" : "Missing"}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-slate-900">Administrator queue</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          An item remains only while the verified record is missing. Recording the fact removes it.
          Nothing here changes a membership or deletes an audit row.
        </p>
        {report.items.length === 0 ? (
          <p className="mt-4 text-sm text-slate-700">No open governance items.</p>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
            {report.items.map((item) => (
              <li key={`${item.code}-${item.subject}`} className="rounded-md bg-slate-50 px-3 py-2">
                <p className="text-sm font-medium text-slate-900">{item.summary}</p>
                <p className="mt-1 font-mono text-xs text-slate-500">{item.code}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-slate-900">Access review</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Dormancy is not determined. No last-activity timestamp is stored, so account age is not
          treated as inactivity. Invited and deactivated memberships are flagged for review and are
          not revoked from this screen.
        </p>
        <p className="mt-2 text-sm text-slate-600">
          {report.catalogGrantsChecked
            ? "Service grants were inspected for this report."
            : "Service-identity grants are checked in the database test, not on this screen."}
        </p>
        <ul className="mt-4 divide-y divide-slate-100">
          {report.accessReview.members.map((member) => (
            <li key={member.memberId} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
              <span className="font-mono text-xs text-slate-700">{member.memberId}</span>
              <span className="text-slate-800">{member.role}</span>
              <span className="text-slate-600">{member.status}</span>
              <span className="text-slate-600">{member.review === "administrator" ? "Needs review" : "No review flag"}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <form action={recordRetentionAction} className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold text-slate-900">Retention decision</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {report.retention.present
              ? `Recorded period: ${report.retention.retentionDays} days, decided ${report.retention.decidedOn}.`
              : "No retention period is recorded."}{" "}
            Saving a period does not delete payer audit rows and does not disable the append-only trigger.
          </p>
          <div className="mt-4 flex flex-col gap-3">
            <label className="text-sm text-slate-700">
              Retention days
              <input
                name="retentionDays"
                type="number"
                min={1}
                max={3650}
                required
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="text-sm text-slate-700">
              Decision date
              <input name="decidedOn" type="date" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <button type="submit" className="rounded-md bg-[#0c2340] px-3 py-2 text-sm font-medium text-white">
              Record retention period
            </button>
          </div>
        </form>

        <form action={assignIncidentOwnerAction} className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold text-slate-900">Incident owner</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {report.incident.ownerAssigned
              ? "An incident owner is assigned."
              : "No incident owner is assigned."}{" "}
            The owner must be an active administrator already in this organization. Stages:{" "}
            {report.incident.stages.join(", ")}.
          </p>
          <div className="mt-4 flex flex-col gap-3">
            <label className="text-sm text-slate-700">
              Administrator
              <select name="ownerMemberId" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2">
                <option value="">Select an administrator</option>
                {administrators.map((member) => (
                  <option key={member.memberId} value={member.memberId}>
                    Administrator {member.memberId.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-700">
              Assignment date
              <input name="assignedOn" type="date" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <button type="submit" className="rounded-md bg-[#0c2340] px-3 py-2 text-sm font-medium text-white">
              Assign incident owner
            </button>
          </div>
        </form>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <form action={attestControlAction} className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold text-slate-900">Recorded control</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            An attestation is a date an administrator records. The application does not invent a
            compliance deadline.
          </p>
          <div className="mt-4 flex flex-col gap-3">
            <label className="text-sm text-slate-700">
              Control
              <select name="controlKey" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2">
                {ORGANIZATIONAL_CONTROLS.map((key) => (
                  <option key={key} value={key}>
                    {CONTROL_LABELS[key] ?? key}
                  </option>
                ))}
                <option value="access_review">Access review</option>
              </select>
            </label>
            <label className="text-sm text-slate-700">
              Attestation date
              <input name="attestedOn" type="date" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm text-slate-700">
              Access-review due date
              <input name="reviewDueOn" type="date" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <button type="submit" className="rounded-md bg-[#0c2340] px-3 py-2 text-sm font-medium text-white">
              Record control
            </button>
          </div>
        </form>

        <form action={authorizeMaintenanceAction} className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold text-slate-900">Maintenance authorization</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            This records that an administrator authorized future retention maintenance for the payer
            audit ledger. It does not delete rows and it does not disable the append-only trigger.
          </p>
          <button type="submit" className="mt-4 rounded-md bg-[#0c2340] px-3 py-2 text-sm font-medium text-white">
            Record maintenance authorization
          </button>
        </form>
      </section>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className="mt-1 text-sm text-slate-900">{value}</dd>
    </div>
  );
}
