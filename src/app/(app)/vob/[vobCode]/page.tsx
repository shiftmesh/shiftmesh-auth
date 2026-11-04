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
  searchParams,
}: {
  params: Promise<{ vobCode: string }>;
  searchParams: Promise<{ eligibility?: string }>;
}) {
  const { vobCode } = await params;
  const { eligibility } = await searchParams;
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
      {eligibilityNotice(eligibility)}
      <EligibilityPanel workspace={workspace} />
      <BenefitsPanel workspace={workspace} />
      <PaRequirementPanel workspace={workspace} />
      <VerificationEvidence evidence={workspace.evidence} />
      <VobChecklist items={workspace.checklist} />
      <VobReview workspace={workspace} />
    </div>
  );
}

function eligibilityNotice(eligibility: string | undefined) {
  if (eligibility === "draft") {
    return (
      <PatientStatusPanel title="Eligibility draft saved">
        The finding is stored on this verification case. The eligibility checklist item
        stays open, and the case remains in progress.
      </PatientStatusPanel>
    );
  }
  if (eligibility === "complete") {
    return (
      <PatientStatusPanel title="Eligibility checklist item complete">
        The eligibility item is complete. The verification case remains in progress until
        the remaining checklist items are finished.
      </PatientStatusPanel>
    );
  }
  if (eligibility === "invalid") {
    return (
      <PatientStatusPanel title="Eligibility could not be saved">
        Use one of the four eligibility findings. The end date must be on or after the
        effective date. Completion requires a verification source, and an effective date
        when the finding is active or inactive.
      </PatientStatusPanel>
    );
  }
  if (eligibility === "access") {
    return (
      <PatientStatusPanel title="Eligibility cannot be saved with this access">
        An administrator, manager, or VOB/PA specialist in this organization can save
        eligibility. Scheduler access does not include this action.
      </PatientStatusPanel>
    );
  }
  if (eligibility === "closed") {
    return (
      <PatientStatusPanel title="Eligibility is closed for this case">
        Verified, unable-to-verify, and completed verification cases keep their stored
        eligibility finding. A not-started, in-progress, or needs-review case can still
        be edited while it has no completion time.
      </PatientStatusPanel>
    );
  }
  if (eligibility === "failed") {
    return (
      <PatientStatusPanel title="Eligibility could not be saved">
        The finding was left unchanged. Refresh the page and try again.
      </PatientStatusPanel>
    );
  }
  return null;
}
