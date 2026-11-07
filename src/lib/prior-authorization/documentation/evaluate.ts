import { isCalendarDate } from "@/lib/patients/coverage";
import { simulatedDocumentationAdapter } from "@/lib/prior-authorization/documentation/catalog";
import type {
  DocumentIndicator,
  DocumentationInquiry,
  DocumentationProposal,
  DocumentationRule,
  DocumentationRuleAdapter,
} from "@/lib/prior-authorization/documentation/types";

const CLOSED = {
  authorizesBilling: false,
  recordsApproval: false,
  recordsSubmission: false,
} as const;

export function proposeDocumentation(input: {
  inquiry: DocumentationInquiry;
  boundOrganizationId: string;
  evaluatedAt: string;
  adapter?: DocumentationRuleAdapter;
}): DocumentationProposal {
  const adapter = input.adapter ?? simulatedDocumentationAdapter;
  const inquiry = input.inquiry;
  if (!input.boundOrganizationId || inquiry.organizationId !== input.boundOrganizationId) {
    return result(input, adapter.id, {
      readiness: "unknown",
      exception: "unknown",
      reason: "The inquiry is outside the signed-in organization.",
      missingItemCodes: [],
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: [],
    });
  }

  const observedMissing = observedMissingCodes(inquiry.documents);
  if (hasConflictingIndicators(inquiry.documents)) {
    return result(input, adapter.id, {
      readiness: "unknown",
      exception: "conflicting",
      reason: "The same documentation item has conflicting presence indicators.",
      missingItemCodes: observedMissing,
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: [],
    });
  }

  if (!inquiry.serviceName?.trim()) {
    return result(input, adapter.id, {
      readiness: "unknown",
      exception: "incomplete",
      reason: "Service is not recorded, so a documentation rule cannot be selected.",
      missingItemCodes: observedMissing,
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: [],
    });
  }

  if (!inquiry.serviceDate || !isCalendarDate(inquiry.serviceDate)) {
    return result(input, adapter.id, {
      readiness: "unknown",
      exception: "incomplete",
      reason: serviceDateReason(observedMissing),
      missingItemCodes: observedMissing,
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: [],
    });
  }

  const keyed = adapter.listRules().filter((rule) => sameService(rule, inquiry));
  const current = keyed.filter((rule) => coversDate(rule, inquiry.serviceDate!));
  if (current.length === 0) {
    return result(input, adapter.id, {
      readiness: "unknown",
      exception: keyed.length > 0 ? "outdated" : "unknown",
      reason:
        keyed.length > 0
          ? "Matching documentation rules exist, but none are effective on the service date."
          : "No simulated documentation rule matches this service.",
      missingItemCodes: observedMissing,
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: keyed.map((rule) => rule.evidenceReference),
    });
  }

  const signatures = new Set(current.map((rule) => itemSignature(rule)));
  if (signatures.size > 1) {
    return result(input, adapter.id, {
      readiness: "unknown",
      exception: "conflicting",
      reason: "Current documentation rules require different items.",
      missingItemCodes: observedMissing,
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: current.map((rule) => rule.evidenceReference),
    });
  }

  const chosen = [...current].sort(byLatestEffective)[0]!;
  const present = satisfiedCodes(inquiry.documents);
  const missingItemCodes = chosen.requiredItems
    .map((item) => item.itemCode)
    .filter((code) => !present.has(normalize(code)));

  if (missingItemCodes.length > 0) {
    return result(input, adapter.id, {
      readiness: "incomplete",
      exception: "incomplete",
      reason: `Required documentation items are not complete: ${missingItemCodes.join(", ")}.`,
      missingItemCodes,
      ruleId: chosen.id,
      ruleVersion: chosen.version,
      evidenceReferences: [chosen.evidenceReference],
    });
  }

  return result(input, adapter.id, {
    readiness: "complete",
    exception: null,
    reason: "Every required documentation item has a complete or not-required indicator.",
    missingItemCodes: [],
    ruleId: chosen.id,
    ruleVersion: chosen.version,
    evidenceReferences: [chosen.evidenceReference],
  });
}

export function unavailableDocumentation(
  organizationId: string,
  evaluatedAt: string,
): DocumentationProposal {
  return {
    organizationId,
    readiness: "unknown",
    exception: "unknown",
    reason: "Documentation indicators could not be loaded. Readiness is unknown.",
    missingItemCodes: [],
    ruleId: null,
    ruleVersion: null,
    evidenceReferences: [],
    evaluatedAt,
    adapterId: simulatedDocumentationAdapter.id,
    ...CLOSED,
  };
}

export function readinessForStoredCases(
  cases: readonly {
    caseCode: string;
    organizationId: string;
    serviceName: string;
    procedureCode?: string | null;
    serviceDate?: string | null;
    serviceOn?: string | null;
    documentItems: readonly DocumentIndicator[] | null;
  }[],
  evaluatedAt: string,
  adapter?: DocumentationRuleAdapter,
):
  | { status: "unavailable" }
  | { status: "ready"; items: { caseCode: string; proposal: DocumentationProposal }[] } {
  if (cases.some((item) => item.documentItems === null)) {
    return { status: "unavailable" };
  }
  return {
    status: "ready",
    items: cases.map((item) => ({
      caseCode: item.caseCode,
      proposal: proposeDocumentation({
        boundOrganizationId: item.organizationId,
        evaluatedAt,
        adapter,
        inquiry: {
          organizationId: item.organizationId,
          serviceName: item.serviceName,
          procedureCode: item.procedureCode ?? null,
          serviceDate: item.serviceDate ?? item.serviceOn ?? null,
          documents: item.documentItems ?? [],
        },
      }),
    })),
  };
}

export function staffDocumentationExceptions(
  items: readonly { caseCode: string; proposal: DocumentationProposal }[],
) {
  return items.filter((item) => item.proposal.readiness !== "complete");
}

function result(
  input: { boundOrganizationId: string; evaluatedAt: string },
  adapterId: string,
  fields: Omit<
    DocumentationProposal,
    | "organizationId"
    | "evaluatedAt"
    | "adapterId"
    | "authorizesBilling"
    | "recordsApproval"
    | "recordsSubmission"
  >,
): DocumentationProposal {
  return {
    organizationId: input.boundOrganizationId,
    evaluatedAt: input.evaluatedAt,
    adapterId,
    ...CLOSED,
    ...fields,
  };
}

function serviceDateReason(observedMissing: readonly string[]) {
  const base = "Service date is not recorded, so a dated documentation rule cannot be selected.";
  if (observedMissing.length === 0) return base;
  return `${base} Stored checklist marks missing: ${observedMissing.join(", ")}.`;
}

function hasConflictingIndicators(documents: readonly DocumentIndicator[]) {
  const seen = new Map<string, string>();
  for (const item of documents) {
    const code = normalize(item.itemCode);
    const previous = seen.get(code);
    if (previous && previous !== item.status) return true;
    seen.set(code, item.status);
  }
  return false;
}

function observedMissingCodes(documents: readonly DocumentIndicator[]) {
  return [
    ...new Set(
      documents.filter((item) => item.status === "missing").map((item) => item.itemCode.trim()),
    ),
  ];
}

function satisfiedCodes(documents: readonly DocumentIndicator[]) {
  const codes = new Set<string>();
  for (const item of documents) {
    if (item.status === "complete" || item.status === "not_required") {
      codes.add(normalize(item.itemCode));
    }
  }
  return codes;
}

function sameService(rule: DocumentationRule, inquiry: DocumentationInquiry) {
  if (normalize(rule.serviceName) !== normalize(inquiry.serviceName)) return false;
  if (!rule.procedureCode) return true;
  return normalizeCode(rule.procedureCode) === normalizeCode(inquiry.procedureCode);
}

function coversDate(rule: DocumentationRule, serviceDate: string) {
  if (serviceDate < rule.effectiveOn) return false;
  if (rule.expiresOn && serviceDate > rule.expiresOn) return false;
  return true;
}

function itemSignature(rule: DocumentationRule) {
  return rule.requiredItems
    .map((item) => normalize(item.itemCode))
    .sort()
    .join("|");
}

function byLatestEffective(left: DocumentationRule, right: DocumentationRule) {
  if (left.effectiveOn !== right.effectiveOn) {
    return right.effectiveOn.localeCompare(left.effectiveOn);
  }
  return left.id.localeCompare(right.id);
}

function normalize(value: string | null | undefined) {
  return value?.trim().toLocaleLowerCase() ?? "";
}

function normalizeCode(value: string | null | undefined) {
  return value?.replace(/\s+/g, "").toUpperCase() ?? "";
}
