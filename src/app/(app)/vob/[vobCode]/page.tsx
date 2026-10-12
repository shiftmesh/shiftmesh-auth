import { notFound, redirect } from "next/navigation";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { BenefitsPanel } from "@/components/vob/benefits-panel";
import { EligibilityPanel } from "@/components/vob/eligibility-panel";
import { PaRequirementPanel } from "@/components/vob/pa-requirement-panel";
import { PatientInsurancePanel } from "@/components/vob/patient-insurance-panel";
import { VerificationEvidence } from "@/components/vob/verification-evidence";
import { VobChecklist } from "@/components/vob/vob-checklist";
import { VobProgress } from "@/components/vob/vob-progress";
import { VobReview } from "@/components/vob/vob-review";
import { VobWorkspaceHeader } from "@/components/vob/vob-workspace-header";
import { getOrganizationVobWorkspace } from "@/lib/vob/read";

export const dynamic = "force-dynamic";

export default async function VobWorkspacePage({
  params,
}: {
  params: Promise<{ vobCode: string }>;
}) {
  const { vobCode } = await params;
  const result = await getOrganizationVobWorkspace(vobCode);

  if (result.status === "unauthenticated") {
    redirect("/login");
  }

  if (result.status === "not-found") {
    notFound();
  }

  if (result.status === "restricted") {
    return (
      <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
        <PatientStatusPanel title="Verification of benefits is limited to operational roles">
          Scheduler membership does not include VOB cases. An administrator, manager, or
          VOB/PA specialist in this organization can open this workspace.
        </PatientStatusPanel>
      </div>
    );
  }

  if (result.status === "error" || result.status === "no-membership") {
    return (
      <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
        <PatientStatusPanel title="This verification case could not be loaded">
          The organization record is temporarily unavailable. Refresh the page and try
          again.
        </PatientStatusPanel>
      </div>
    );
  }

  const { workspace } = result;

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
      <VobWorkspaceHeader workspace={workspace} />
      <VobProgress currentStage={workspace.vobCase.currentStage} />
      <PatientInsurancePanel workspace={workspace} />
      <EligibilityPanel workspace={workspace} />
      <BenefitsPanel workspace={workspace} />
      <PaRequirementPanel workspace={workspace} />
      <VerificationEvidence evidence={workspace.evidence} />
      <VobChecklist items={workspace.checklist} />
      <VobReview workspace={workspace} />
    </div>
  );
}
