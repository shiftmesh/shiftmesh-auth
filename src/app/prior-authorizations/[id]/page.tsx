import { notFound } from "next/navigation";
import { PaDecisionPanel } from "@/components/pa/pa-decision-panel";
import { PaDocumentationPanel } from "@/components/pa/pa-documentation-panel";
import { PaExpirationPanel } from "@/components/pa/pa-expiration-panel";
import { PaFollowUpPanel } from "@/components/pa/pa-follow-up-panel";
import { PaProgress } from "@/components/pa/pa-progress";
import { PaReauthorizationPanel } from "@/components/pa/pa-reauthorization-panel";
import { PaRequirementPanel } from "@/components/pa/pa-requirement-panel";
import { PaReviewPanel } from "@/components/pa/pa-review-panel";
import { PaSubmissionPanel } from "@/components/pa/pa-submission-panel";
import { PaUtilizationPanel } from "@/components/pa/pa-utilization-panel";
import { PaWorkspaceHeader } from "@/components/pa/pa-workspace-header";
import { NextActionCard } from "@/components/patients/next-action-card";
import { getPaWorkspace, listPaIds } from "@/data/prior-authorizations";

export function generateStaticParams() {
  return listPaIds().map((id) => ({ id }));
}

export default async function PriorAuthorizationWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const workspace = getPaWorkspace(id);

  if (!workspace) {
    notFound();
  }

  const { patient, authorization } = workspace;

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-6">
      <PaWorkspaceHeader patient={patient} authorization={authorization} />
      <NextActionCard
        action={authorization.nextAction}
        lastPayerFollowUp={authorization.nextAction.lastPayerFollowUp}
      />
      <PaProgress authorization={authorization} />
      <PaRequirementPanel authorization={authorization} />
      <PaDocumentationPanel authorization={authorization} />
      <PaReviewPanel authorization={authorization} />
      <PaSubmissionPanel authorization={authorization} />
      <PaFollowUpPanel authorization={authorization} />
      <PaDecisionPanel authorization={authorization} />
      <PaUtilizationPanel authorization={authorization} />
      <PaExpirationPanel authorization={authorization} />
      <PaReauthorizationPanel authorization={authorization} />
    </div>
  );
}
