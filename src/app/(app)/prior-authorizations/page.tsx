import { redirect } from "next/navigation";
import { PaLiveQueue } from "@/components/pa/pa-live-queue";
import { PaQueueHeader } from "@/components/pa/pa-queue-header";
import { PatientStatusPanel } from "@/components/patients/patient-status-panel";
import { MetricCard } from "@/components/dashboard/metric-card";
import { OrganizationRecordNotice } from "@/components/layout/organization-record-notice";
import { PaDocumentationExceptions } from "@/components/pa/pa-documentation-exceptions";
import { PaRequirementExceptions } from "@/components/pa/pa-requirement-exceptions";
import { filterPaQueue, priorAuthorizationCounts, type PaQueueCase } from "@/lib/prior-authorization/model";
import { proposeDocumentation } from "@/lib/prior-authorization/documentation/evaluate";
import { inquiryFromStoredCase, proposeRequirement } from "@/lib/prior-authorization/requirement/evaluate";
import { listOrganizationPriorAuthorizations } from "@/lib/prior-authorization/read";

export const dynamic = "force-dynamic";

export default async function PriorAuthorizationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const result = await listOrganizationPriorAuthorizations();

  if (result.status === "unauthenticated") {
    redirect("/login");
  }

  const rows = result.status === "ok" ? filterPaQueue(result.cases, q) : [];
  const summary = result.status === "ok" ? summarize(result.cases) : null;
  const proposals = result.status === "ok" ? requirementProposals(result.cases) : [];
  const documentation = result.status === "ok" ? documentationProposals(result.cases) : [];

  return (
    <div className="mx-auto flex max-w-[90rem] flex-col gap-8">
      <PaQueueHeader query={q} />
      <OrganizationRecordNotice subject="Organization records" />
      {result.status === "restricted" ? (
        <PatientStatusPanel title="Prior authorization is limited to operational roles">
          Scheduler membership does not include prior authorization cases. An administrator,
          manager, or VOB/PA specialist in this organization can open these records.
        </PatientStatusPanel>
      ) : null}
      {result.status === "error" || result.status === "no-membership" ? (
        <PatientStatusPanel title="Prior authorizations could not be loaded">
          The organization queue is temporarily unavailable. Refresh the page and try again.
        </PatientStatusPanel>
      ) : null}
      {result.status === "ok" && summary ? (
        <>
          {result.truncated ? (
            <PatientStatusPanel title="Showing the first 1,000 prior authorization cases">
              The queue reached the read limit, so these counts can be incomplete.
            </PatientStatusPanel>
          ) : null}
          <section
            aria-label="Prior authorization counts"
            className="grid gap-4 sm:grid-cols-3"
          >
            <MetricCard metric={summary.total} />
            <MetricCard metric={summary.missingDecision} />
            <MetricCard metric={summary.denials} />
          </section>
          <PaRequirementExceptions items={proposals} />
          <PaDocumentationExceptions items={documentation} />
          <PaLiveQueue rows={rows} organizationEmpty={result.cases.length === 0} />
        </>
      ) : null}
    </div>
  );
}

function documentationProposals(cases: readonly PaQueueCase[]) {
  const evaluatedAt = new Date().toISOString();
  return cases.map((item) => ({
    caseCode: item.caseCode,
    proposal: proposeDocumentation({
      boundOrganizationId: item.organizationId,
      evaluatedAt,
      inquiry: {
        organizationId: item.organizationId,
        serviceName: item.serviceName,
        procedureCode: null,
        serviceDate: null,
        documents: item.documentItems,
      },
    }),
  }));
}

function requirementProposals(cases: readonly PaQueueCase[]) {
  const evaluatedAt = new Date().toISOString();
  return cases.map((item) => ({
    caseCode: item.caseCode,
    proposal: proposeRequirement({
      boundOrganizationId: item.organizationId,
      evaluatedAt,
      inquiry: inquiryFromStoredCase(item),
    }),
  }));
}

function summarize(cases: Parameters<typeof priorAuthorizationCounts>[0]) {
  const counts = priorAuthorizationCounts(cases);
  return {
    total: {
      id: "pa-total",
      label: "Cases",
      value: String(counts.total),
      supportingText: "Prior authorization episodes in this organization",
      tone: "neutral" as const,
    },
    missingDecision: {
      id: "pa-missing-decision",
      label: "No current decision",
      value: String(counts.withoutCurrentDecision),
      supportingText: "Absent rows and placeholder decisions are not approvals",
      tone: "attention" as const,
    },
    denials: {
      id: "pa-denials",
      label: "Denied",
      value: String(counts.denials),
      supportingText: "Stored denials have zero approved units",
      tone: "negative" as const,
    },
  };
}
