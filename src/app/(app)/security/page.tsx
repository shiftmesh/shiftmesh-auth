import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { ReadinessView } from "@/components/security/readiness-view";
import { loadSecurityReport } from "@/lib/security/read";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const result = await loadSecurityReport();
  if (result.status === "unauthenticated") redirect("/login");
  if (result.status === "restricted") {
    return (
      <div className="mx-auto max-w-[90rem]">
        <PatientStatusPanel title="Security governance is limited to administrators">
          This readiness queue is separate from treatment authorization work. A manager, specialist,
          or scheduler cannot review it or record a governance decision.
        </PatientStatusPanel>
      </div>
    );
  }
  if (result.status !== "ok") {
    return (
      <div className="mx-auto max-w-[90rem]">
        <PatientStatusPanel title="Security governance could not be read">
          The readiness report stays unavailable when the governance records cannot be read. An
          empty report is not treated as a completed review.
        </PatientStatusPanel>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Security readiness</h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
          Administrator review of access, retention, incident ownership, and organizational
          controls. Decisions are recorded for this organization only.
        </p>
      </header>
      <ReadinessView report={result.report} administrators={result.administrators} />
    </div>
  );
}
