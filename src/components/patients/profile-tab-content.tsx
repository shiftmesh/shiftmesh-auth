import { AuthorizationSnapshot } from "@/components/patients/authorization-snapshot";
import { AuthorizationSummary } from "@/components/patients/authorization-summary";
import { ActivityTimeline } from "@/components/patients/activity-timeline";
import { DocumentChecklist } from "@/components/patients/document-checklist";
import { InsuranceSummary } from "@/components/patients/insurance-summary";
import { NextActionCard } from "@/components/patients/next-action-card";
import { OverviewStats } from "@/components/patients/overview-stats";
import { VobSummary } from "@/components/patients/vob-summary";
import type { OperationalPatient, ProfileTab } from "@/types/patient";

export function ProfileTabContent({
  patient,
  tab,
}: {
  patient: OperationalPatient;
  tab: ProfileTab;
}) {
  switch (tab) {
    case "insurance":
      return <InsuranceSummary insurance={patient.insurance} />;
    case "vob":
      return <VobSummary vob={patient.vob} />;
    case "authorization":
      return <AuthorizationSummary authorization={patient.authorization} />;
    case "documents":
      return (
        <DocumentChecklist
          items={patient.documents}
          completenessPercent={patient.documentCompletenessPercent}
        />
      );
    case "activity":
      return <ActivityTimeline items={patient.activity} />;
    default:
      return (
        <div className="flex flex-col gap-6">
          <OverviewStats patient={patient} />
          <NextActionCard action={patient.nextAction} />
          <AuthorizationSnapshot authorization={patient.authorization} />
        </div>
      );
  }
}
