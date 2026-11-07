import type { DocumentIndicator } from "@/lib/prior-authorization/documentation/types";
import type { DocumentationRuleAdapter } from "@/lib/prior-authorization/documentation/types";
import { proposeDocumentation } from "@/lib/prior-authorization/documentation/evaluate";
import {
  proposeRequirement,
} from "@/lib/prior-authorization/requirement/evaluate";
import type { PayerRequirementAdapter } from "@/lib/prior-authorization/requirement/types";
import type {
  PacketAudit,
  PacketDisposition,
  PacketDraft,
  PacketEligibility,
  PacketExceptionKind,
  PacketLine,
} from "@/lib/prior-authorization/packet/types";

const CLOSED = {
  submitsAuthorization: false,
  recordsApproval: false,
  authorizesBilling: false,
} as const;

export type PacketFacts = {
  organizationId: string;
  caseId: string;
  caseCode: string;
  serviceName: string | null;
  procedureCode: string | null;
  serviceDate: string | null;
  payerName: string | null;
  planType: string | null;
  prerequisites: readonly string[];
  documents: readonly DocumentIndicator[] | null;
  eligibility: PacketEligibility;
};

export function preparePacket(input: {
  facts: PacketFacts;
  boundOrganizationId: string;
  evaluatedAt: string;
  requirementAdapter?: PayerRequirementAdapter;
  documentationAdapter?: DocumentationRuleAdapter;
}): PacketDraft {
  const facts = input.facts;
  if (!input.boundOrganizationId || facts.organizationId !== input.boundOrganizationId) {
    return draft(input, {
      disposition: "blocked",
      exception: "unknown",
      reason: "The packet is outside the signed-in organization.",
      evidenceReferences: [],
      missingItemCodes: [],
      lines: [missingLine("organization", "signed-in organization")],
      ruleIds: [],
      requirementAdapterId: null,
      documentationAdapterId: null,
    });
  }

  if (facts.documents === null || facts.eligibility.state === "unavailable") {
    return draft(input, {
      disposition: "unavailable",
      exception: null,
      reason: unavailableReason(facts),
      evidenceReferences: [],
      missingItemCodes: [],
      lines: [missingLine("packet facts", "could not be loaded")],
      ruleIds: [],
      requirementAdapterId: null,
      documentationAdapterId: null,
    });
  }

  const administrative = administrativeGaps(facts);
  if (administrative.length > 0) {
    return draft(input, {
      disposition: "blocked",
      exception: "incomplete",
      reason: `Required packet facts are not recorded: ${administrative.join(", ")}.`,
      evidenceReferences: [],
      missingItemCodes: [],
      lines: [
        ...verifiedLines(facts),
        ...administrative.map((item) => missingLine(item, "not recorded")),
      ],
      ruleIds: [],
      requirementAdapterId: null,
      documentationAdapterId: null,
    });
  }

  const requirement = proposeRequirement({
    boundOrganizationId: input.boundOrganizationId,
    evaluatedAt: input.evaluatedAt,
    adapter: input.requirementAdapter,
    inquiry: {
      organizationId: facts.organizationId,
      payerName: facts.payerName,
      planType: facts.planType,
      serviceName: facts.serviceName,
      procedureCode: facts.procedureCode,
      serviceDate: facts.serviceDate,
      prerequisites: facts.prerequisites,
    },
  });
  const documentation = proposeDocumentation({
    boundOrganizationId: input.boundOrganizationId,
    evaluatedAt: input.evaluatedAt,
    adapter: input.documentationAdapter,
    inquiry: {
      organizationId: facts.organizationId,
      serviceName: facts.serviceName,
      procedureCode: facts.procedureCode,
      serviceDate: facts.serviceDate,
      documents: facts.documents,
    },
  });

  const evidenceReferences = unique([
    ...requirement.evidenceReferences,
    ...documentation.evidenceReferences,
  ]);
  const ruleIds = unique(
    [requirement.ruleId, documentation.ruleId].filter((item): item is string => Boolean(item)),
  );
  const clinicalCodes = unique([
    ...documentation.missingItemCodes,
    ...requirement.unmetPrerequisites,
  ]);
  const lines = [
    ...verifiedLines(facts),
    ...ruleLines(requirement.ruleId, requirement.ruleVersion, requirement.answer),
    ...ruleLines(documentation.ruleId, documentation.ruleVersion, documentation.readiness),
    ...evidenceReferences.map((reference) => ({
      kind: "simulated_rule" as const,
      label: "Evidence reference",
      value: reference,
    })),
    ...clinicalCodes.map((code) => ({
      kind: "clinical_review" as const,
      label: "Awaiting clinical review",
      value: code,
    })),
  ];

  if (requirement.exception) {
    return draft(input, {
      disposition: "blocked",
      exception: requirement.exception,
      reason: requirement.reason,
      evidenceReferences,
      missingItemCodes: clinicalCodes,
      lines,
      ruleIds,
      requirementAdapterId: requirement.adapterId,
      documentationAdapterId: documentation.adapterId,
    });
  }

  if (facts.eligibility.state !== "verified" || facts.eligibility.status !== "active") {
    return draft(input, {
      disposition: "blocked",
      exception: "eligibility",
      reason: eligibilityReason(facts.eligibility),
      evidenceReferences,
      missingItemCodes: [],
      lines: [...lines, missingLine("eligibility", eligibilityValue(facts.eligibility))],
      ruleIds,
      requirementAdapterId: requirement.adapterId,
      documentationAdapterId: documentation.adapterId,
    });
  }

  if (
    documentation.exception === "conflicting" ||
    documentation.exception === "outdated" ||
    documentation.exception === "unknown"
  ) {
    return draft(input, {
      disposition: "blocked",
      exception: documentation.exception,
      reason: documentation.reason,
      evidenceReferences,
      missingItemCodes: documentation.missingItemCodes,
      lines,
      ruleIds,
      requirementAdapterId: requirement.adapterId,
      documentationAdapterId: documentation.adapterId,
    });
  }

  if (requirement.answer === "not_required") {
    return draft(input, {
      disposition: "not_required",
      exception: null,
      reason: requirement.reason,
      evidenceReferences,
      missingItemCodes: clinicalCodes,
      lines,
      ruleIds,
      requirementAdapterId: requirement.adapterId,
      documentationAdapterId: documentation.adapterId,
    });
  }

  if (documentation.exception || documentation.readiness !== "complete") {
    return draft(input, {
      disposition: "blocked",
      exception: documentation.exception ?? "incomplete",
      reason: documentation.reason,
      evidenceReferences,
      missingItemCodes: documentation.missingItemCodes,
      lines,
      ruleIds,
      requirementAdapterId: requirement.adapterId,
      documentationAdapterId: documentation.adapterId,
    });
  }

  return draft(input, {
    disposition: "submission_ready",
    exception: null,
    reason: "Verified facts and current simulated rules support a packet draft.",
    evidenceReferences,
    missingItemCodes: [],
    lines,
    ruleIds,
    requirementAdapterId: requirement.adapterId,
    documentationAdapterId: documentation.adapterId,
    submissionReady: true,
  });
}

export function prepareStoredPacket(
  authorization: {
    id: string;
    organizationId: string;
    caseCode: string;
    serviceName: string;
    procedureCode: string | null;
    serviceOn: string | null;
    payerName: string | null;
    planType: string | null;
    documentItems: readonly DocumentIndicator[] | null;
    eligibility: PacketEligibility;
  },
  evaluatedAt: string,
) {
  return preparePacket({
    boundOrganizationId: authorization.organizationId,
    evaluatedAt,
    facts: {
      organizationId: authorization.organizationId,
      caseId: authorization.id,
      caseCode: authorization.caseCode,
      serviceName: authorization.serviceName,
      procedureCode: authorization.procedureCode,
      serviceDate: authorization.serviceOn,
      payerName: authorization.payerName,
      planType: authorization.planType,
      prerequisites: [],
      documents: authorization.documentItems,
      eligibility: authorization.eligibility,
    },
  });
}

export function prepareStoredPackets(
  cases: readonly Parameters<typeof prepareStoredPacket>[0][],
  evaluatedAt: string,
):
  | { status: "unavailable" }
  | { status: "ready"; drafts: PacketDraft[] } {
  if (
    cases.some(
      (item) => item.documentItems === null || item.eligibility.state === "unavailable",
    )
  ) {
    return { status: "unavailable" };
  }
  return {
    status: "ready",
    drafts: cases.map((item) => prepareStoredPacket(item, evaluatedAt)),
  };
}

export function staffPacketExceptions(drafts: readonly PacketDraft[]) {
  return drafts.filter((item) => item.disposition === "blocked");
}

function draft(
  input: { facts: PacketFacts; boundOrganizationId: string; evaluatedAt: string },
  fields: {
    disposition: PacketDisposition;
    exception: PacketExceptionKind | null;
    reason: string;
    evidenceReferences: readonly string[];
    missingItemCodes: readonly string[];
    lines: readonly PacketLine[];
    ruleIds: readonly string[];
    requirementAdapterId: string | null;
    documentationAdapterId: string | null;
    submissionReady?: boolean;
  },
): PacketDraft {
  const submissionReady = fields.submissionReady === true && fields.disposition === "submission_ready";
  const audit: PacketAudit = {
    source: "prior-authorization-packet",
    disposition: fields.disposition,
    requirementAdapterId: fields.requirementAdapterId,
    documentationAdapterId: fields.documentationAdapterId,
    ruleIds: fields.ruleIds,
  };
  const fingerprintFacts =
    input.facts.organizationId === input.boundOrganizationId
      ? input.facts
      : { ...input.facts, documents: null, prerequisites: [] };
  const packet: Omit<PacketDraft, "packetKey"> = {
    organizationId: input.boundOrganizationId,
    caseCode: input.facts.caseCode,
    disposition: fields.disposition,
    exception: fields.exception,
    reason: fields.reason,
    serviceName: input.facts.serviceName,
    procedureCode: input.facts.procedureCode,
    serviceDate: input.facts.serviceDate,
    evidenceReferences: fields.evidenceReferences,
    missingItemCodes: fields.missingItemCodes,
    lines: fields.lines,
    evaluatedAt: input.evaluatedAt,
    submissionReady,
    ...CLOSED,
    audit,
  };
  return {
    ...packet,
    packetKey: fingerprint(fingerprintFacts, packet),
  };
}

function fingerprint(facts: PacketFacts, packet: Omit<PacketDraft, "packetKey">) {
  const documents =
    facts.documents === null
      ? "unavailable"
      : facts.documents
          .map((item) => `${item.reference}:${item.itemCode}:${item.status}`)
          .sort()
          .join(",");
  const eligibility =
    facts.eligibility.state === "unavailable"
      ? "unavailable"
      : `${facts.eligibility.state}:${facts.eligibility.status}:${facts.eligibility.coverageReference}`;
  return [
    facts.organizationId,
    facts.caseId,
    facts.caseCode,
    facts.serviceName ?? "",
    facts.procedureCode ?? "",
    facts.serviceDate ?? "",
    facts.payerName ?? "",
    facts.planType ?? "",
    [...facts.prerequisites].sort().join(","),
    documents,
    eligibility,
    packet.disposition,
    packet.exception ?? "",
    packet.missingItemCodes.join(","),
    packet.evidenceReferences.join(","),
    packet.audit.ruleIds.join(","),
  ].join("\u001f");
}

function administrativeGaps(facts: PacketFacts) {
  const missing: string[] = [];
  if (!facts.procedureCode?.trim()) missing.push("procedure code");
  if (!facts.serviceDate?.trim()) missing.push("service date");
  return missing;
}

function verifiedLines(facts: PacketFacts): PacketLine[] {
  const lines: PacketLine[] = [
    { kind: "verified_fact", label: "Case", value: facts.caseCode },
  ];
  if (facts.serviceName?.trim()) {
    lines.push({ kind: "verified_fact", label: "Service", value: facts.serviceName.trim() });
  }
  if (facts.procedureCode?.trim()) {
    lines.push({ kind: "verified_fact", label: "Procedure code", value: facts.procedureCode.trim() });
  }
  if (facts.serviceDate?.trim()) {
    lines.push({ kind: "verified_fact", label: "Service date", value: facts.serviceDate.trim() });
  }
  if (facts.eligibility.state === "verified") {
    lines.push({
      kind: "verified_fact",
      label: "Eligibility",
      value: facts.eligibility.status,
    });
  }
  return lines;
}

function ruleLines(ruleId: string | null, version: string | null, value: string): PacketLine[] {
  if (!ruleId) return [];
  return [
    { kind: "simulated_rule", label: "Rule", value: `${ruleId} ${version ?? ""}`.trim() },
    { kind: "simulated_rule", label: "Rule result", value },
  ];
}

function missingLine(label: string, value: string): PacketLine {
  return { kind: "missing", label, value };
}

function unavailableReason(facts: PacketFacts) {
  if (facts.documents === null && facts.eligibility.state === "unavailable") {
    return "Documentation indicators and eligibility facts could not be loaded. No packet draft was prepared.";
  }
  if (facts.documents === null) {
    return "Documentation indicators could not be loaded. No packet draft was prepared.";
  }
  return "Eligibility facts could not be loaded. No packet draft was prepared.";
}

function eligibilityReason(eligibility: PacketEligibility) {
  if (eligibility.state === "verified" && eligibility.status === "inactive") {
    return "Verified eligibility is inactive, so the packet stays blocked.";
  }
  if (eligibility.state === "unverified") {
    return "Eligibility is not verified, so the packet stays blocked.";
  }
  return "Eligibility facts could not be loaded. No packet draft was prepared.";
}

function eligibilityValue(eligibility: PacketEligibility) {
  if (eligibility.state === "unavailable") return "could not be loaded";
  return eligibility.status;
}

function unique(values: readonly string[]) {
  return [...new Set(values)];
}
