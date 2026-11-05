import { notFound, redirect } from "next/navigation";
import { PaCaseRecord } from "@/components/pa/pa-case-record";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { getOrganizationPriorAuthorization } from "@/lib/prior-authorization/read";

export const dynamic = "force-dynamic";

export default async function PriorAuthorizationWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getOrganizationPriorAuthorization(id);

  if (result.status === "unauthenticated") {
    redirect("/login");
  }
  if (result.status === "not-found") {
    notFound();
  }
  if (result.status === "restricted") {
    return (
      <div className="mx-auto max-w-[90rem]">
        <PatientStatusPanel title="Prior authorization is limited to operational roles">
          Scheduler membership does not include prior authorization cases. An administrator,
          manager, or VOB/PA specialist in this organization can open these records.
        </PatientStatusPanel>
      </div>
    );
  }
  if (result.status === "error" || result.status === "no-membership") {
    return (
      <div className="mx-auto max-w-[90rem]">
        <PatientStatusPanel title="Prior authorization could not be loaded">
          This case is temporarily unavailable. Refresh the page and try again.
        </PatientStatusPanel>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[90rem]">
      <PaCaseRecord authorization={result.authorization} />
    </div>
  );
}
