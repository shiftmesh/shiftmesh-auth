import { notFound } from "next/navigation";
import { NextActionCard } from "@/components/patients/next-action-card";
import { BenefitsPanel } from "@/components/vob/benefits-panel";
import { EligibilityPanel } from "@/components/vob/eligibility-panel";
import { PaRequirementPanel } from "@/components/vob/pa-requirement-panel";
import { PatientInsurancePanel } from "@/components/vob/patient-insurance-panel";
import { VerificationEvidence } from "@/components/vob/verification-evidence";
import { VobChecklist } from "@/components/vob/vob-checklist";
import { VobProgress } from "@/components/vob/vob-progress";
import { VobReview } from "@/components/vob/vob-review";
import { VobWorkspaceHeader } from "@/components/vob/vob-workspace-header";
import { getVobWorkspace, listVobPatientIds } from "@/data/vob";

export function generateStaticParams() {
  return listVobPatientIds().map((patientId) => ({ patientId }));
}

export default async function VobWorkspacePage({
  params,
}: {
  params: Promise<{ patientId: string }>;
}) {
  const { patientId } = await params;
  const workspace = getVobWorkspace(patientId);

  if (!workspace) {
    notFound();
  }

  const { patient, vob } = workspace;

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
      <VobWorkspaceHeader patient={patient} queueStatus={vob.queueStatus} />
      <NextActionCard action={vob.nextAction} />
      <VobProgress currentStage={vob.currentStage} />
      <PatientInsurancePanel patient={patient} />
      <EligibilityPanel vob={vob} />
      <BenefitsPanel vob={vob} />
      <PaRequirementPanel vob={vob} />
      <VerificationEvidence vob={vob} />
      <VobChecklist vob={vob} />
      <VobReview vob={vob} />
    </div>
  );
}
