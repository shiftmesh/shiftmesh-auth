import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { loadReadinessReport } from "@/lib/readiness/read";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const STATUS_LABEL = {
  passed: "Passed",
  failed: "Failed",
  missing_evidence: "Missing evidence",
  deployment_blocker: "Deployment blocker",
} as const;

function statusLabel(id: string, status: keyof typeof STATUS_LABEL) {
  if (id === "hipaa_claim") return "Not claimed";
  if (id === "payer_gate") return "Disabled";
  return STATUS_LABEL[status];
}

export default async function ReadinessPage() {
  const result = await loadReadinessReport();
  if (result.status === "unauthenticated") redirect("/login");
  if (result.status === "restricted") {
    return (
      <div className="mx-auto max-w-[90rem]">
        <PatientStatusPanel title="Readiness is limited to administrators">
          This report is read-only. It does not apply migrations, start a worker, or connect a payer.
        </PatientStatusPanel>
      </div>
    );
  }
  if (result.status !== "ok") {
    return (
      <div className="mx-auto max-w-[90rem]">
        <PatientStatusPanel title="Readiness could not be read">
          A missing attestation read is not treated as approval, and the decision stays unavailable.
        </PatientStatusPanel>
      </div>
    );
  }
  const report = result.report;
  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Nonproduction readiness</h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
          Synthetic checks describe the local workflow only. They do not authorize hosted
          migrations, credentials, workers, payer connections, PHI processing, or deployment.
        </p>
      </header>
      <section className="rounded-lg border border-slate-300 bg-white p-5">
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Decision</p>
        <p className="mt-2 text-3xl font-semibold text-slate-900">NO-GO</p>
        <p className="mt-2 text-sm text-slate-600">
          HIPAA certification claimed: No. Real payer operations: disabled. Workers activated: no.
          Hosted migration applied: no.
        </p>
      </section>
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-slate-900">Checks</h2>
        <ul className="mt-4 divide-y divide-slate-100">
          {report.checks.map((check) => (
            <li key={check.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:justify-between">
              <div>
                <p className="text-sm font-medium text-slate-900">{check.title}</p>
                <p className="text-sm text-slate-600">{check.detail}</p>
              </div>
              <p className="text-sm text-slate-700">{statusLabel(check.id, check.status)}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
