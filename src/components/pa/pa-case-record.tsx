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
import { prepareAppeal } from "@/lib/prior-authorization/appeal/prepare";
import { monitorAuthorization } from "@/lib/prior-authorization/monitoring/monitor";
import { describeAuthorizationUse } from "@/lib/prior-authorization/monitoring/presentation";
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
  const authorizationUse = describeAuthorizationUse(monitored, packet.disposition);
  const appeal = prepareAppeal({
    source: "stored",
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
    ["Queue status", queueStatusLabel(authorization.queueStatus)],
    ["Decision", decisionLabel(authorization.decision)],
    ["Due", recordedDateLabel(authorization.dueOn)],
    ["Submitted", recordedDateLabel(authorization.submittedAt)],
    ["Decision date", recordedDateLabel(authorization.decision?.decisionOn ?? null)],
    ["Effective", recordedDateLabel(authorization.decision?.effectiveOn ?? null)],
    ["Expires", recordedDateLabel(authorization.decision?.expirationOn ?? null)],
    ["Approved units", approvedUnitsLabel(authorization.decision)],
    ["Used units", unitsLabel(authorization.usedUnits)],
    ["Remaining units", monitored.remainingUnits === null ? "Unknown" : String(monitored.remainingUnits)],
    ["Authorization status", authorizationUse.authorizationLabel],
    ["Appeal draft", appeal.status === "not_eligible" ? "Not an appeal candidate" : appeal.status.replaceAll("_", " ")],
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
        {documentation.readiness}. {documentation.reason} {authorizationUse.packetLabel}.{" "}
        {packet.reason}{" "}
        {packet.missingItemCodes.length > 0
          ? `Awaiting clinical review: ${packet.missingItemCodes.join(", ")}. `
          : ""}
        {authorizationUse.notice} Remaining units are{" "}
        {monitored.remainingUnits === null ? "unknown" : monitored.remainingUnits}. Reauthorization
        readiness is {monitored.reauthorization}. This does not submit a reauthorization, extend an
        approval, or change utilization. Appeal draft is {appeal.status.replaceAll("_", " ")}.{" "}
        {appeal.status === "not_eligible"
          ? "Only a stored denial can start an appeal."
          : "No appeal deadline is recorded. The expiration date and operational due date were not used."}{" "}
        Medical necessity, signatures, and provider attestations are not included. The draft is not
        submitted and does not establish authorization.
      </p>
    </section>
  );
}
