import type { DocumentIndicator } from "@/lib/prior-authorization/documentation/types";
import type { DenialReason } from "@/lib/prior-authorization/model";

/** Administrative appeal preparation. Medical necessity is never generated. */
export const APPEAL_PREPARATION_RULE_ID = "FA-ADMIN-2026";
export const APPEAL_PREPARATION_RULE_VERSION = "2026.1";

const CLOSED = {
  medicalNecessityIncluded: false,
  signatureIncluded: false,
  submitted: false,
  establishesAuthorization: false,
  appealDeadline: null,
  deadlineSource: "not_recorded",
} as const;

export type AppealDraftStatus = "ready_for_review" | "incomplete" | "unavailable" | "not_eligible";

export type AppealException = {
  issueKey: string;
  explanation: string;
};

export type AppealDraft = {
  organizationId: string;
  caseCode: string;
  status: AppealDraftStatus;
  denialReasonCode: string | null;
  serviceName: string | null;
  procedureCode: string | null;
  payerName: string | null;
  planType: string | null;
  decisionOn: string | null;
  appealDeadline: null;
  deadlineSource: "not_recorded";
  evidenceReferences: readonly { reference: string; itemCode: string; status: string }[];
  unresolved: readonly string[];
  nextActions: readonly string[];
  medicalNecessityIncluded: false;
  signatureIncluded: false;
  submitted: false;
  establishesAuthorization: false;
  evaluatedAt: string;
  ruleId: string;
  ruleVersion: string;
  exceptions: readonly AppealException[];
};

export type AppealSource = "stored" | "simulated";

export function prepareAppeal(input: {
  source: AppealSource;
  boundOrganizationId: string;
  evaluatedAt: string;
  authorization: {
    organizationId: string;
    caseCode: string;
    serviceName: string | null;
    procedureCode: string | null;
    payerName: string | null;
    planType: string | null;
    queueStatus: string;
    decision: {
      kind: "none" | "approved" | "partial_approval" | "denied";
      decisionOn?: string | null;
      approvedUnits: number;
      denialReason?: DenialReason;
    } | null;
    documentItems: readonly DocumentIndicator[] | null;
  };
}): AppealDraft {
  const blank = emptyDraft(input.boundOrganizationId, input.evaluatedAt);
  if (input.source === "simulated") {
    return { ...blank, caseCode: "", status: "not_eligible" };
  }
  if (!input.boundOrganizationId || input.authorization.organizationId !== input.boundOrganizationId) {
    return { ...blank, caseCode: "" };
  }
  const decision = input.authorization.decision;
  if (!decision || decision.kind !== "denied") {
    return { ...blank, caseCode: input.authorization.caseCode, status: "not_eligible" };
  }

  const reason = decision.denialReason ?? { state: "absent" as const };
  const documents = input.authorization.documentItems;
  const exceptions: AppealException[] = [];
  const unresolved: string[] = [];
  const nextActions: string[] = [
    "Clinical review is required before any medical-necessity statement.",
    "No signature or provider attestation is included.",
  ];

  if (documents === null) {
    exceptions.push({
      issueKey: "appeal:unavailable",
      explanation: "Documentation indicators could not be loaded. The appeal draft is unavailable.",
    });
    return {
      ...blank,
      caseCode: input.authorization.caseCode,
      status: "unavailable",
      payerName: input.authorization.payerName,
      planType: input.authorization.planType,
      serviceName: input.authorization.serviceName,
      procedureCode: input.authorization.procedureCode,
      decisionOn: decision.decisionOn ?? null,
      unresolved,
      nextActions,
      exceptions,
    };
  }

  const conflict = hasConflict(input.authorization.queueStatus, documents);
  if (conflict) {
    exceptions.push({
      issueKey: "appeal:conflict",
      explanation: "Appeal records conflict. No medical-necessity argument was created.",
    });
    unresolved.push("conflicting records");
    nextActions.unshift("Resolve the conflicting appeal records.");
  }

  if (reason.state === "structured") {
    // The code is copied. The free-text explanation is not.
  } else if (reason.state === "withheld") {
    exceptions.push({
      issueKey: "appeal:denial_reason",
      explanation: "A denial reason is stored in a form that was not copied.",
    });
    unresolved.push("denial reason");
    nextActions.unshift("Record a structured denial reason code.");
  } else {
    exceptions.push({
      issueKey: "appeal:denial_reason",
      explanation: "No structured denial reason is recorded.",
    });
    unresolved.push("denial reason");
    nextActions.unshift("Record a structured denial reason code.");
  }

  if (!input.authorization.procedureCode) {
    exceptions.push({
      issueKey: "appeal:procedure_code",
      explanation: "The procedure code is not recorded. None was invented.",
    });
    unresolved.push("procedure code");
  }

  const missingItems = [
    ...new Set(
      documents.filter((item) => item.status === "missing").map((item) => item.itemCode.trim()),
    ),
  ];
  if (documents.length === 0 || missingItems.length > 0) {
    exceptions.push({
      issueKey: "appeal:documents",
      explanation:
        missingItems.length > 0
          ? `Supporting checklist items are missing: ${missingItems.join(", ")}.`
          : "No supporting checklist items are recorded.",
    });
    unresolved.push(...(missingItems.length > 0 ? missingItems : ["supporting documents"]));
    nextActions.unshift("Add the missing supporting checklist items.");
  }

  const ready =
    exceptions.length === 0 &&
    reason.state === "structured" &&
    Boolean(input.authorization.procedureCode);
  return {
    ...blank,
    caseCode: input.authorization.caseCode,
    status: ready ? "ready_for_review" : "incomplete",
    denialReasonCode: reason.state === "structured" ? reason.code : null,
    serviceName: input.authorization.serviceName,
    procedureCode: input.authorization.procedureCode,
    payerName: input.authorization.payerName,
    planType: input.authorization.planType,
    decisionOn: decision.decisionOn ?? null,
    evidenceReferences: documents.map((item) => ({
      reference: item.reference,
      itemCode: item.itemCode,
      status: item.status,
    })),
    unresolved,
    nextActions,
    exceptions: ready ? [] : exceptions,
  };
}

function emptyDraft(organizationId: string, evaluatedAt: string): AppealDraft {
  return {
    organizationId,
    caseCode: "",
    status: "unavailable",
    denialReasonCode: null,
    serviceName: null,
    procedureCode: null,
    payerName: null,
    planType: null,
    decisionOn: null,
    evidenceReferences: [],
    unresolved: [],
    nextActions: [],
    evaluatedAt,
    ruleId: APPEAL_PREPARATION_RULE_ID,
    ruleVersion: APPEAL_PREPARATION_RULE_VERSION,
    exceptions: [],
    ...CLOSED,
  };
}

function hasConflict(queueStatus: string, documents: readonly DocumentIndicator[]) {
  if (queueStatus === "approved" || queueStatus === "partial_approval") return true;
  const seen = new Map<string, string>();
  for (const item of documents) {
    const code = item.itemCode.trim().toLocaleLowerCase();
    const previous = seen.get(code);
    if (previous && previous !== item.status) return true;
    seen.set(code, item.status);
  }
  return false;
}
