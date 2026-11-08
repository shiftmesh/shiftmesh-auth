import Link from "next/link";
import {
  approvedUnitsLabel,
  decisionLabel,
  queueStatusLabel,
  recordedDateLabel,
  requirementLabel,
  unitsLabel,
  type PaQueueCase,
} from "@/lib/prior-authorization/model";
import {
  proposeDocumentation,
  unavailableDocumentation,
} from "@/lib/prior-authorization/documentation/evaluate";
import { monitorAuthorization } from "@/lib/prior-authorization/monitoring/monitor";
import { prepareStoredPacket } from "@/lib/prior-authorization/packet/prepare";
import { inquiryFromStoredCase, proposeRequirement } from "@/lib/prior-authorization/requirement/evaluate";
import { requirementAnswerLabel } from "@/components/pa/pa-requirement-exceptions";

export function PaCaseRecord({ authorization }: { authorization: PaQueueCase }) {
  const evaluatedAt = new Date().toISOString();
  const documentation =
    authorization.documentItems === null
      ? unavailableDocumentation(authorization.organizationId, evaluatedAt)
      : proposeDocumentation({
          boundOrganizationId: authorization.organizationId,
          evaluatedAt,
          inquiry: {
            organizationId: authorization.organizationId,
            serviceName: authorization.serviceName,
            procedureCode: authorization.procedureCode,
            serviceDate: authorization.serviceOn,
            documents: authorization.documentItems,
          },
        });
  const packet = prepareStoredPacket(authorization, evaluatedAt);
  const monitored = monitorAuthorization({
    boundOrganizationId: authorization.organizationId,
    evaluatedAt,
    authorization,
  });
  const proposal = proposeRequirement({
    boundOrganizationId: authorization.organizationId,
    evaluatedAt: new Date().toISOString(),
    inquiry: inquiryFromStoredCase(authorization),
  });
  const fields = [
    ["Patient", `${authorization.patientName} (${authorization.patientCode})`],
    ["Program", authorization.program],
    ["Service", authorization.serviceName],
    ["Procedure code", authorization.procedureCode ?? "Not recorded"],
    ["Service date", recordedDateLabel(authorization.serviceOn)],
    ["Stage", `${authorization.stage}. ${authorization.stageLabel}`],
    ["Stored requirement", requirementLabel(authorization.requirement)],
    ["Proposed requirement", requirementAnswerLabel(proposal.answer)],
    ["Authorization status", queueStatusLabel(authorization.queueStatus)],
    ["Decision", decisionLabel(authorization.decision)],
    ["Due", recordedDateLabel(authorization.dueOn)],
    ["Submitted", recordedDateLabel(authorization.submittedAt)],
    ["Decision date", recordedDateLabel(authorization.decision?.decisionOn ?? null)],
    ["Effective", recordedDateLabel(authorization.decision?.effectiveOn ?? null)],
    ["Expires", recordedDateLabel(authorization.decision?.expirationOn ?? null)],
    ["Approved units", approvedUnitsLabel(authorization.decision)],
    ["Used units", unitsLabel(authorization.usedUnits)],
    ["Remaining units", monitored.remainingUnits === null ? "Unknown" : String(monitored.remainingUnits)],
    ["Authorization monitoring", monitored.status],
  ];

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <p className="text-sm text-slate-500">
        <Link href="/prior-authorizations" className="underline underline-offset-4">
          Prior authorizations
        </Link>
      </p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
        {authorization.caseCode}
      </h1>
      <p className="mt-2 max-w-2xl text-[15px] leading-6 text-slate-600">
        Stored authorization facts for this organization. Queue status and workflow stage do
        not change the payer decision. A missing or placeholder decision is not an approval
        and does not authorize billing.
      </p>
      <dl className="mt-6 grid gap-4 sm:grid-cols-2">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</dt>
            <dd className="mt-1 text-[15px] text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 max-w-2xl text-sm leading-6 text-slate-600">
        {proposal.reason} Rule {proposal.ruleId ?? "not recorded"}, version{" "}
        {proposal.ruleVersion ?? "not recorded"}. Documentation readiness is{" "}
        {documentation.readiness}. {documentation.reason} Packet disposition is{" "}
        {packet.disposition.replaceAll("_", " ")}. {packet.reason}{" "}
        {packet.missingItemCodes.length > 0
          ? `Awaiting clinical review: ${packet.missingItemCodes.join(", ")}. `
          : ""}
        Evidence references:{" "}
        {packet.evidenceReferences.length > 0 ? packet.evidenceReferences.join(", ") : "not recorded"}.
        The draft is not sent to a payer, does not record approval, and does not authorize billing.
        Authorization monitoring is {monitored.status}. Remaining units are{" "}
        {monitored.remainingUnits === null ? "unknown" : monitored.remainingUnits}. Reauthorization
        readiness is {monitored.reauthorization}. This does not submit a reauthorization, extend an
        approval, or change utilization.
      </p>
    </section>
  );
}
