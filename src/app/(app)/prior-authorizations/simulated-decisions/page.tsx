import { redirect } from "next/navigation";
import { SimulatedDecisionForm } from "@/components/pa/simulated-decision-form";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { getOperatorContext } from "@/lib/auth/membership";
import { REQUEST_LOCAL_DEDUPLICATION_NOTICE } from "@/lib/prior-authorization/simulated-decision/notices";

export const dynamic = "force-dynamic";

export default async function SimulatedDecisionsPage() {
  const access = await getOperatorContext();
  if (access.status === "unauthenticated") redirect("/login");
  if (access.status !== "ok" || access.operator.role === "scheduler") {
    return (
      <div className="mx-auto max-w-[90rem]">
        <PatientStatusPanel title="Simulated payer decisions are limited to operational roles">
          Scheduler membership cannot process fictional payer responses.
        </PatientStatusPanel>
      </div>
    );
  }
  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Simulated payer decision</h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
          Process one fictional payer response for a case in this organization. The result is not
          stored and does not authorize treatment, billing, or a real payer submission.{" "}
          {REQUEST_LOCAL_DEDUPLICATION_NOTICE}
        </p>
      </header>
      <SimulatedDecisionForm />
    </div>
  );
}
