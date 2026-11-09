import { isCalendarDate } from "@/lib/patients/coverage";
import { summarizeWorkflowOperations } from "@/lib/workflow/resume";
import { proposeDocumentation } from "@/lib/prior-authorization/documentation/evaluate";
import type { DocumentIndicator } from "@/lib/prior-authorization/documentation/types";
import { canonicalPaCode, READ_ATTEMPT_LIMIT, type FactRead } from "@/lib/prior-authorization/model";
import { prepareStoredPacket } from "@/lib/prior-authorization/packet/prepare";
import type { PacketEligibility } from "@/lib/prior-authorization/packet/types";
import { prepareAppeal } from "@/lib/prior-authorization/appeal/prepare";
import { monitorAuthorization } from "@/lib/prior-authorization/monitoring/monitor";
import {
  SIMULATED_DECISION_ADAPTER_ID,
  SIMULATED_DECISION_MODEL_VERSION,
  processSimulatedPayerResponses,
} from "@/lib/prior-authorization/simulated-decision/process";
import { inquiryFromStoredCase, proposeRequirement } from "@/lib/prior-authorization/requirement/evaluate";
import { PAYER_ATTEMPT_LIMIT } from "@/lib/vob/automation/retry";

const CLOSED = {
  recordsApproval: false,
  authorizesBilling: false,
  submitsAuthorization: false,
} as const;

const VOB_CODE = /^VOB-[0-9]+$/;

const STAFF_WORKFLOW_CATEGORIES = new Set([
  "missing_eligibility",
  "conflicting_eligibility",
  "outdated_eligibility",
  "unverifiable",
  "missing_documentation",
  "permanent",
  "retry_exhausted",
]);

export const EXCEPTION_TYPES = [
  "system_failure",
  "missing_fact",
  "clinical_review",
  "rule_conflict",
  "outdated_rule",
  "unknown_rule",
  "eligibility",
  "expiration",
  "utilization",
  "authorization_conflict",
  "simulated_decision",
  "appeal",
] as const;

export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

export const EXCEPTION_URGENCY = ["overdue", "due", "scheduled", "unscheduled"] as const;

export type ExceptionUrgency = (typeof EXCEPTION_URGENCY)[number];

export const EXCEPTION_ORIGINS = [
  "case",
  "eligibility",
  "requirement",
  "documentation",
  "packet",
  "read",
  "simulated",
  "workflow",
] as const;

export type ExceptionOrigin = (typeof EXCEPTION_ORIGINS)[number];

export type WorkflowQueueException = {
  id: string;
  organizationId: string;
  jobId: string;
  stage: string;
  category: string;
  posture?:
    | "awaiting_evidence"
    | "ready_for_reevaluation"
    | "resumed"
    | "still_blocked"
    | "administratively_closed";
};

export const NEXT_ACTIONS = [
  "retry_read",
  "review_failed_read",
  "record_procedure_code",
  "record_service_date",
  "record_payer",
  "record_plan",
  "review_checklist_item",
  "review_prerequisite",
  "resolve_conflict",
  "confirm_current_rule",
  "review_unknown_requirement",
  "review_eligibility",
  "prepare_reauthorization",
  "review_reauthorization",
  "record_expiration",
  "record_utilization",
  "review_simulated_response",
  "record_denial_reason",
  "review_appeal_documents",
  "resolve_appeal_conflict",
  "await_corrective_evidence",
  "reevaluate_workflow",
  "review_blocked_workflow",
  "review_administrative_closure",
] as const;

export type NextAction = (typeof NEXT_ACTIONS)[number];

export type WorkItem = {
  id: string;
  organizationId: string;
  subject: "prior_authorization" | "vob" | "queue";
  subjectId: string;
  subjectCode: string;
  href: string | null;
  issueKey: string;
  type: ExceptionType;
  urgency: ExceptionUrgency;
  dueOn: string | null;
  recovery: "retry" | "staff";
  nextAction: NextAction;
  attempts: number;
  attemptLimit: number;
  recordsApproval: false;
  authorizesBilling: false;
  submitsAuthorization: false;
  audit: {
    sources: readonly ExceptionOrigin[];
    ruleId: string | null;
    ruleVersion: string | null;
    evidenceReferences: readonly string[];
    explanation: string;
  };
};

export type ExceptionBoard = {
  staff: readonly WorkItem[];
  retrying: readonly WorkItem[];
  actionableCount: number;
  blockedCaseCount: number | null;
  noHumanActionCount: number | null;
  sourcesIncomplete: boolean;
  eligibilityUnavailable: boolean;
  workflowOperations: {
    automated: number;
    blocked: number;
    recovered: number;
    humanRequired: number;
  } | null;
  fingerprint: string;
};

export type PaExceptionCase = {
  id: string;
  organizationId: string;
  caseCode: string;
  dueOn: string | null;
  serviceName: string;
  procedureCode: string | null;
  serviceOn: string | null;
  payerName: string | null;
  planType: string | null;
  documentItems: readonly DocumentIndicator[] | null;
  eligibility: PacketEligibility;
  documentRead: FactRead;
  eligibilityRead: FactRead;
  queueStatus: string;
  decision: {
    kind: "none" | "approved" | "partial_approval" | "denied";
    decisionOn?: string | null;
    effectiveOn: string | null;
    expirationOn: string | null;
    approvedUnits: number;
    denialReason?: import("@/lib/prior-authorization/model").DenialReason;
  } | null;
  usedUnits: number | null;
};

export type VobSubject = {
  id: string;
  organizationId: string;
  vobCode: string;
  dueOn: string | null;
};

export type EligibilityReview = {
  organizationId: string;
  vobCaseId: string;
  vobCode: string | null;
  dueOn: string | null;
  reason: string;
  receivedAt: string;
};

type Draft = {
  issueKey: string;
  type: ExceptionType;
  recovery: "retry" | "staff";
  nextAction: NextAction;
  attempts: number;
  attemptLimit: number;
  sources: ExceptionOrigin[];
  ruleId: string | null;
  ruleVersion: string | null;
  evidenceReferences: string[];
  explanation: string;
};

export function buildExceptionBoard(input: {
  boundOrganizationId: string;
  evaluatedAt: string;
  priorAuthorizations: readonly PaExceptionCase[] | null;
  priorAuthorizationRead: FactRead;
  vobSubjects: readonly VobSubject[] | null;
  vobRead: FactRead;
  eligibilityReviews: readonly EligibilityReview[] | null;
  eligibilityRead: FactRead;
  simulatedResponses?: readonly unknown[];
  workflowExceptions?: readonly WorkflowQueueException[] | null;
  workflowEvents?: readonly { action: string }[] | null;
}): ExceptionBoard {
  const items: WorkItem[] = [];
  const loaded = new Set<string>();
  const sourcesIncomplete =
    input.priorAuthorizations === null ||
    input.vobSubjects === null ||
    input.eligibilityReviews === null ||
    input.workflowExceptions === null ||
    input.workflowEvents === null;

  if (input.priorAuthorizations === null) {
    items.push(
      queueItem(input, "prior_authorization", "Prior authorization cases", input.priorAuthorizationRead),
    );
  } else {
    for (const item of input.priorAuthorizations) {
      if (item.organizationId !== input.boundOrganizationId) continue;
      loaded.add(subjectKey("prior_authorization", item.id));
      items.push(...paItems(input.boundOrganizationId, input.evaluatedAt, item));
    }
  }

  if (input.vobSubjects === null) {
    if (input.vobRead.unavailable) {
      items.push(queueItem(input, "vob", "Verification cases", input.vobRead));
    }
  } else {
    for (const subject of input.vobSubjects) {
      if (subject.organizationId !== input.boundOrganizationId) continue;
      loaded.add(subjectKey("vob", subject.id));
    }
  }

  if (input.eligibilityReviews === null) {
    items.push(queueItem(input, "eligibility", "Eligibility exceptions", input.eligibilityRead));
  } else {
    for (const review of input.eligibilityReviews) {
      if (review.organizationId !== input.boundOrganizationId) continue;
      items.push(eligibilityItem(input.boundOrganizationId, input.evaluatedAt, review));
    }
  }

  if (input.simulatedResponses && input.simulatedResponses.length > 0 && input.priorAuthorizations) {
    const processed = processSimulatedPayerResponses({
      boundOrganizationId: input.boundOrganizationId,
      evaluatedAt: input.evaluatedAt,
      knownCases: input.priorAuthorizations
        .filter((item) => item.organizationId === input.boundOrganizationId)
        .map((item) => ({
          id: item.id,
          caseCode: item.caseCode,
          organizationId: item.organizationId,
        })),
      responses: input.simulatedResponses,
    });
    for (const exception of processed.exceptions) {
      items.push(
        workItem({
          organizationId: input.boundOrganizationId,
          evaluatedAt: input.evaluatedAt,
          subject: "prior_authorization",
          subjectId: exception.caseId,
          subjectCode: exception.caseCode,
          href: canonicalPaCode(exception.caseCode)
            ? `/prior-authorizations/${exception.caseCode}`
            : null,
          dueOn: null,
          draft: {
            issueKey: exception.issueKey,
            type: "simulated_decision",
            recovery: "staff",
            nextAction: "review_simulated_response",
            attempts: 0,
            attemptLimit: 0,
            sources: ["simulated"],
            ruleId: SIMULATED_DECISION_ADAPTER_ID,
            ruleVersion: SIMULATED_DECISION_MODEL_VERSION,
            evidenceReferences: [],
            explanation: exception.explanation,
          },
        }),
      );
    }
  }

  if (input.workflowExceptions === null) {
    items.push(queueItem(input, "queue", "Workflow exceptions", { attempts: 1, unavailable: true, transient: false }));
  } else if (input.workflowExceptions) {
    for (const exception of input.workflowExceptions) {
      if (exception.organizationId !== input.boundOrganizationId) continue;
      if (!STAFF_WORKFLOW_CATEGORIES.has(exception.category)) continue;
      if ((exception.posture ?? "awaiting_evidence") === "resumed") continue;
      items.push(workflowQueueItem(input.boundOrganizationId, input.evaluatedAt, exception));
    }
  }

  const deduped = dedupe(items);
  const staff = deduped.filter((item) => item.recovery === "staff").sort(byPriority);
  const retrying = deduped.filter((item) => item.recovery === "retry").sort(byPriority);
  const staffSubjects = new Set(
    staff.filter((item) => item.subject !== "queue").map((item) => subjectKey(item.subject, item.subjectId)),
  );
  const blockedSubjects = new Set(
    deduped
      .filter((item) => item.subject !== "queue")
      .map((item) => subjectKey(item.subject, item.subjectId)),
  );
  const noHumanAction = [...loaded].filter((key) => !staffSubjects.has(key)).length;

  return {
    staff,
    retrying,
    actionableCount: staff.length,
    blockedCaseCount: sourcesIncomplete ? null : blockedSubjects.size,
    noHumanActionCount: sourcesIncomplete ? null : noHumanAction,
    sourcesIncomplete,
    eligibilityUnavailable: input.eligibilityReviews === null,
    workflowOperations:
      !input.workflowExceptions || input.workflowEvents === null
        ? null
        : summarizeWorkflowOperations({
            exceptions: input.workflowExceptions
              .filter((exception) => exception.organizationId === input.boundOrganizationId)
              .map((exception) => ({
                category: exception.category,
                resumePosture: exception.posture ?? "awaiting_evidence",
                resolution: exception.posture === "administratively_closed" ? "authorized" : null,
              })),
            events: input.workflowEvents ?? [],
          }),
    fingerprint: deduped
      .map((item) =>
        [item.id, item.recovery, item.urgency, item.nextAction, item.audit.explanation].join("|"),
      )
      .sort()
      .join("\n"),
  };
}

export function resolveClearedExceptions(
  previous: readonly WorkItem[],
  next: readonly WorkItem[],
) {
  const open = new Set(next.map((item) => item.id));
  return previous
    .filter((item) => !open.has(item.id))
    .map((item) => ({
      id: item.id,
      subjectCode: item.subjectCode,
      sources: item.audit.sources,
      explanation: "The underlying issue is no longer present.",
    }));
}

function paItems(organizationId: string, evaluatedAt: string, item: PaExceptionCase) {
  const packet = prepareStoredPacket(item, evaluatedAt);
  const requirement = proposeRequirement({
    boundOrganizationId: organizationId,
    evaluatedAt,
    inquiry: inquiryFromStoredCase(item),
  });
  const documentation =
    item.documentItems === null
      ? null
      : proposeDocumentation({
          boundOrganizationId: organizationId,
          evaluatedAt,
          inquiry: {
            organizationId,
            serviceName: item.serviceName,
            procedureCode: item.procedureCode,
            serviceDate: item.serviceOn,
            documents: item.documentItems,
          },
        });
  const drafts: Draft[] = [];
  const factsMissing = !item.procedureCode || !item.serviceOn;
  const eligibilityDown = item.eligibility.state === "unavailable";

  if (item.documentItems === null) {
    drafts.push(readDraft("documents", "Documentation indicators", item.documentRead));
  }
  if (eligibilityDown) {
    drafts.push(readDraft("eligibility", "Eligibility facts", item.eligibilityRead));
  }
  if (!item.procedureCode) {
    drafts.push(
      factDraft(
        "procedure_code",
        "record_procedure_code",
        "Procedure code is not recorded.",
        origins(true, true, packet.disposition !== "unavailable", false),
      ),
    );
  }
  if (!item.serviceOn) {
    drafts.push(
      factDraft(
        "service_date",
        "record_service_date",
        "Service date is not recorded.",
        origins(true, true, packet.disposition !== "unavailable", documentation !== null),
      ),
    );
  }
  if (!factsMissing && !eligibilityDown && documentation) {
    if (requirement.exception === "conflicting" || documentation.exception === "conflicting") {
      drafts.push(
        ruleDraft("rule_conflict", "resolve_conflict", "Current rules or indicators conflict.", [
          requirement.exception === "conflicting" ? "requirement" : null,
          documentation.exception === "conflicting" ? "documentation" : null,
          packet.exception === "conflicting" ? "packet" : null,
        ]),
      );
    } else if (requirement.exception === "outdated" || documentation.exception === "outdated") {
      drafts.push(
        ruleDraft("outdated_rule", "confirm_current_rule", "No current rule covers the service date.", [
          requirement.exception === "outdated" ? "requirement" : null,
          documentation.exception === "outdated" ? "documentation" : null,
          packet.exception === "outdated" ? "packet" : null,
        ]),
      );
    } else if (requirement.exception === "unknown" || documentation.exception === "unknown") {
      drafts.push(
        ruleDraft(
          "unknown_rule",
          "review_unknown_requirement",
          "No current rule resolves this case. Unknown is not approval.",
          ["requirement", documentation.exception === "unknown" ? "documentation" : null, "packet"],
        ),
      );
    } else if (requirement.unmetPrerequisites.length > 0) {
      for (const code of requirement.unmetPrerequisites) {
        drafts.push({
          issueKey: `prerequisite:${code}`,
          type: "clinical_review",
          recovery: "staff",
          nextAction: "review_prerequisite",
          attempts: 0,
          attemptLimit: 0,
          sources: ["requirement", "packet"],
          ruleId: requirement.ruleId,
          ruleVersion: requirement.ruleVersion,
          evidenceReferences: [...requirement.evidenceReferences],
          explanation: `Prerequisite ${code} is not recorded.`,
        });
      }
    } else if (
      requirement.answer === "required" &&
      requirement.exception === null &&
      documentation.ruleId &&
      documentation.missingItemCodes.length > 0
    ) {
      for (const code of documentation.missingItemCodes) {
        drafts.push({
          issueKey: `item:${code}`,
          type: "clinical_review",
          recovery: "staff",
          nextAction: "review_checklist_item",
          attempts: 0,
          attemptLimit: 0,
          sources: ["documentation", "packet"],
          ruleId: documentation.ruleId,
          ruleVersion: documentation.ruleVersion,
          evidenceReferences: [...documentation.evidenceReferences],
          explanation: `Checklist item ${code} is not complete.`,
        });
      }
    } else if (requirement.exception === "incomplete" && !item.payerName) {
      drafts.push(
        factDraft("payer", "record_payer", "Payer is not recorded.", ["case", "requirement", "packet"]),
      );
    } else if (requirement.exception === "incomplete" && !item.planType) {
      drafts.push(
        factDraft("plan", "record_plan", "Plan type is not recorded.", ["case", "requirement", "packet"]),
      );
    }
  } else if (!factsMissing && !eligibilityDown) {
    if (requirement.exception === "conflicting") {
      drafts.push(
        ruleDraft("rule_conflict", "resolve_conflict", "Current rules or indicators conflict.", [
          "requirement",
          "packet",
        ]),
      );
    } else if (requirement.exception === "outdated") {
      drafts.push(
        ruleDraft("outdated_rule", "confirm_current_rule", "No current rule covers the service date.", [
          "requirement",
          "packet",
        ]),
      );
    } else if (requirement.exception === "unknown") {
      drafts.push(
        ruleDraft(
          "unknown_rule",
          "review_unknown_requirement",
          "No current rule resolves this case. Unknown is not approval.",
          ["requirement", "packet"],
        ),
      );
    } else if (requirement.unmetPrerequisites.length > 0) {
      for (const code of requirement.unmetPrerequisites) {
        drafts.push({
          issueKey: `prerequisite:${code}`,
          type: "clinical_review",
          recovery: "staff",
          nextAction: "review_prerequisite",
          attempts: 0,
          attemptLimit: 0,
          sources: ["requirement"],
          ruleId: requirement.ruleId,
          ruleVersion: requirement.ruleVersion,
          evidenceReferences: [...requirement.evidenceReferences],
          explanation: `Prerequisite ${code} is not recorded.`,
        });
      }
    }
  }
  if (!eligibilityDown && item.eligibility.state === "verified" && item.eligibility.status === "inactive") {
    drafts.push(eligibilityDraft("Verified eligibility is inactive."));
  } else if (!eligibilityDown && item.eligibility.state === "unverified") {
    drafts.push(eligibilityDraft("Eligibility is not verified."));
  }

  const monitored = monitorAuthorization({
    boundOrganizationId: organizationId,
    evaluatedAt,
    authorization: item,
  });
  const href = canonicalPaCode(item.caseCode) ? `/prior-authorizations/${item.caseCode}` : null;
  return [
    ...drafts.map((draft) =>
      workItem({
        organizationId,
        evaluatedAt,
        subject: "prior_authorization",
        subjectId: item.id,
        subjectCode: item.caseCode,
        href,
        dueOn: item.dueOn,
        draft,
      }),
    ),
    ...prepareAppeal({
      source: "stored",
      boundOrganizationId: organizationId,
      evaluatedAt,
      authorization: item,
    }).exceptions.map((issue) =>
      workItem({
        organizationId,
        evaluatedAt,
        subject: "prior_authorization",
        subjectId: item.id,
        subjectCode: item.caseCode,
        href,
        dueOn: null,
        draft: {
          issueKey: issue.issueKey,
          type: "appeal",
          recovery: "staff",
          nextAction: appealAction(issue.issueKey),
          attempts: 0,
          attemptLimit: 0,
          sources: ["case"],
          ruleId: "FA-ADMIN-2026",
          ruleVersion: "2026.1",
          evidenceReferences: [],
          explanation: issue.explanation,
        },
      }),
    ),
    ...monitored.exceptions.map((issue) =>
      workItem({
        organizationId,
        evaluatedAt,
        subject: "prior_authorization",
        subjectId: item.id,
        subjectCode: item.caseCode,
        href,
        dueOn: issue.deadline,
        draft: {
          issueKey: issue.issueKey,
          type: issue.type,
          recovery: "staff",
          nextAction: issue.nextAction,
          attempts: 0,
          attemptLimit: 0,
          sources: ["case"],
          ruleId: issue.ruleId,
          ruleVersion: issue.ruleVersion,
          evidenceReferences: [...issue.evidenceReferences],
          explanation: issue.explanation,
        },
      }),
    ),
  ];
}

function appealAction(issueKey: string): NextAction {
  if (issueKey === "appeal:denial_reason") return "record_denial_reason";
  if (issueKey === "appeal:documents") return "review_appeal_documents";
  if (issueKey === "appeal:conflict") return "resolve_appeal_conflict";
  if (issueKey === "appeal:procedure_code") return "record_procedure_code";
  return "review_failed_read";
}

function eligibilityItem(
  organizationId: string,
  evaluatedAt: string,
  review: EligibilityReview,
) {
  const code = review.vobCode && VOB_CODE.test(review.vobCode) ? review.vobCode : null;
  return workItem({
    organizationId,
    evaluatedAt,
    subject: "vob",
    subjectId: review.vobCaseId,
    subjectCode: code ?? "VOB case",
    href: code ? `/vob/${code}` : null,
    dueOn: review.dueOn,
    draft: {
      issueKey: "eligibility:human_review",
      type: "eligibility",
      recovery: "staff",
      nextAction: "review_eligibility",
      attempts: PAYER_ATTEMPT_LIMIT,
      attemptLimit: PAYER_ATTEMPT_LIMIT,
      sources: ["eligibility"],
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: [],
      explanation: review.reason,
    },
  });
}

function queueItem(
  input: { boundOrganizationId: string; evaluatedAt: string },
  key: string,
  label: string,
  read: FactRead,
) {
  const draft = readDraft(key, label, read);
  return workItem({
    organizationId: input.boundOrganizationId,
    evaluatedAt: input.evaluatedAt,
    subject: "queue",
    subjectId: key,
    subjectCode: label,
    href: null,
    dueOn: null,
    draft,
  });
}

function readDraft(key: string, label: string, read: FactRead): Draft {
  const retry = read.transient && read.attempts < READ_ATTEMPT_LIMIT;
  return {
    issueKey: `read:${key}`,
    type: "system_failure",
    recovery: retry ? "retry" : "staff",
    nextAction: retry ? "retry_read" : "review_failed_read",
    attempts: read.attempts,
    attemptLimit: READ_ATTEMPT_LIMIT,
    sources: ["read"],
    ruleId: null,
    ruleVersion: null,
    evidenceReferences: [],
    explanation: retry
      ? `${label} could not be loaded. An automatic read retry is still available.`
      : read.transient
        ? `${label} could not be loaded. Automatic read retries are exhausted. This is not an approval.`
        : `${label} could not be loaded. The read failed and was not retried. This is not an empty result and it is not an approval.`,
  };
}

function factDraft(
  key: string,
  nextAction: NextAction,
  explanation: string,
  sources: ExceptionOrigin[],
): Draft {
  return {
    issueKey: `fact:${key}`,
    type: "missing_fact",
    recovery: "staff",
    nextAction,
    attempts: 0,
    attemptLimit: 0,
    sources,
    ruleId: null,
    ruleVersion: null,
    evidenceReferences: [],
    explanation,
  };
}

function ruleDraft(
  type: ExceptionType,
  nextAction: NextAction,
  explanation: string,
  sources: readonly (ExceptionOrigin | null)[],
): Draft {
  return {
    issueKey: `rule:${type}`,
    type,
    recovery: "staff",
    nextAction,
    attempts: 0,
    attemptLimit: 0,
    sources: sources.filter((source): source is ExceptionOrigin => source !== null),
    ruleId: null,
    ruleVersion: null,
    evidenceReferences: [],
    explanation,
  };
}

function eligibilityDraft(explanation: string): Draft {
  return {
    issueKey: "eligibility:status",
    type: "eligibility",
    recovery: "staff",
    nextAction: "review_eligibility",
    attempts: 0,
    attemptLimit: 0,
    sources: ["case", "packet"],
    ruleId: null,
    ruleVersion: null,
    evidenceReferences: [],
    explanation,
  };
}

function origins(
  fromCase: boolean,
  fromRequirement: boolean,
  fromPacket: boolean,
  fromDocumentation: boolean,
): ExceptionOrigin[] {
  const sources: ExceptionOrigin[] = [];
  if (fromCase) sources.push("case");
  if (fromRequirement) sources.push("requirement");
  if (fromDocumentation) sources.push("documentation");
  if (fromPacket) sources.push("packet");
  return sources;
}

function workflowQueueItem(
  organizationId: string,
  evaluatedAt: string,
  exception: WorkflowQueueException,
): WorkItem {
  const posture = exception.posture ?? "awaiting_evidence";
  const missing = exception.category.startsWith("missing_") || exception.category === "unverifiable";
  const human =
    " Human authorization is required. Administrator-entered facts are not payer-verified.";
  const explanation =
    posture === "ready_for_reevaluation"
      ? `Ready for reevaluation at ${exception.stage}. Resumption has not been applied.${human}`
      : posture === "still_blocked" && exception.category !== "permanent" && exception.category !== "retry_exhausted"
        ? `Blocked recovery at ${exception.stage} for ${exception.category}. Newer evidence is stale, contradictory, or invalid.${human}`
        : posture === "still_blocked"
          ? `Still blocked at ${exception.stage} for ${exception.category}. This is not an automated recovery.${human}`
          : posture === "administratively_closed"
            ? `Administratively closed but not evidence-verified. Closure is not corrected evidence.${human}`
            : `Awaiting evidence for ${exception.category} at ${exception.stage}. This is not a payer authorization.${human}`;
  const nextAction =
    posture === "ready_for_reevaluation"
      ? "reevaluate_workflow"
      : posture === "still_blocked"
        ? "review_blocked_workflow"
        : posture === "administratively_closed"
          ? "review_administrative_closure"
          : "await_corrective_evidence";
  return workItem({
    organizationId,
    evaluatedAt,
    subject: "queue",
    subjectId: exception.jobId,
    subjectCode: exception.stage,
    href: null,
    dueOn: null,
    draft: {
      issueKey: `workflow:${exception.category}:${posture}`,
      type:
        exception.category === "conflicting_eligibility"
          ? "rule_conflict"
          : exception.category === "outdated_eligibility"
            ? "outdated_rule"
            : missing
              ? "missing_fact"
              : "system_failure",
      recovery: "staff",
      nextAction,
      attempts: 0,
      attemptLimit: 0,
      sources: ["workflow"],
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: [],
      explanation,
    },
  });
}

function workItem(input: {
  organizationId: string;
  evaluatedAt: string;
  subject: WorkItem["subject"];
  subjectId: string;
  subjectCode: string;
  href: string | null;
  dueOn: string | null;
  draft: Draft;
}): WorkItem {
  const dueOn = input.dueOn && isCalendarDate(input.dueOn) ? input.dueOn : null;
  return {
    id: `${input.subject}:${input.subjectId}:${input.draft.issueKey}`,
    organizationId: input.organizationId,
    subject: input.subject,
    subjectId: input.subjectId,
    subjectCode: input.subjectCode,
    href: input.href,
    issueKey: input.draft.issueKey,
    type: input.draft.type,
    urgency: urgencyFor(dueOn, input.evaluatedAt),
    dueOn,
    recovery: input.draft.recovery,
    nextAction: input.draft.nextAction,
    attempts: input.draft.attempts,
    attemptLimit: input.draft.attemptLimit,
    ...CLOSED,
    audit: {
      sources: input.draft.sources,
      ruleId: input.draft.ruleId,
      ruleVersion: input.draft.ruleVersion,
      evidenceReferences: input.draft.evidenceReferences,
      explanation: input.draft.explanation,
    },
  };
}

function urgencyFor(dueOn: string | null, evaluatedAt: string): ExceptionUrgency {
  const day = evaluatedAt.slice(0, 10);
  if (!dueOn || !isCalendarDate(dueOn) || !isCalendarDate(day)) return "unscheduled";
  if (dueOn < day) return "overdue";
  if (dueOn === day) return "due";
  return "scheduled";
}

function dedupe(items: readonly WorkItem[]) {
  const byId = new Map<string, WorkItem>();
  for (const item of items) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
      continue;
    }
    const primary = attentionRank(item) < attentionRank(existing) ? item : existing;
    const secondary = primary === item ? existing : item;
    const dueOn = earlierDue(existing.dueOn, item.dueOn);
    byId.set(item.id, {
      ...primary,
      dueOn,
      urgency: urgencyRank(existing.urgency) <= urgencyRank(item.urgency) ? existing.urgency : item.urgency,
      audit: {
        ...primary.audit,
        sources: [...new Set([...existing.audit.sources, ...item.audit.sources])],
        evidenceReferences: [
          ...new Set([...existing.audit.evidenceReferences, ...item.audit.evidenceReferences]),
        ],
        explanation:
          existing.audit.explanation === item.audit.explanation
            ? primary.audit.explanation
            : `${primary.audit.explanation} ${secondary.audit.explanation}`,
      },
    });
  }
  return [...byId.values()];
}

function earlierDue(left: string | null, right: string | null) {
  if (!left) return right;
  if (!right) return left;
  return left < right ? left : right;
}

function byPriority(left: WorkItem, right: WorkItem) {
  const attention = attentionRank(left) - attentionRank(right);
  if (attention !== 0) return attention;
  const urgency = urgencyRank(left.urgency) - urgencyRank(right.urgency);
  if (urgency !== 0) return urgency;
  const leftDue = left.dueOn ?? "9999-99-99";
  const rightDue = right.dueOn ?? "9999-99-99";
  if (leftDue !== rightDue) return leftDue.localeCompare(rightDue);
  if (left.subjectCode !== right.subjectCode) return left.subjectCode.localeCompare(right.subjectCode);
  return left.issueKey.localeCompare(right.issueKey);
}

function attentionRank(item: WorkItem) {
  const key = item.issueKey;
  if (key.includes("retry_exhausted") || key.includes(":permanent")) return 0;
  if (item.type === "rule_conflict" || key.includes("conflicting")) return 1;
  if (item.urgency === "overdue") return 2;
  if (item.urgency === "due") return 3;
  if (
    item.type === "missing_fact" ||
    key.includes("missing_") ||
    key.includes("outdated") ||
    key.includes("unverifiable")
  ) {
    return 4;
  }
  if (item.audit.explanation.startsWith("Blocked recovery") || item.audit.explanation.startsWith("Still blocked")) {
    return 5;
  }
  return 6;
}

function urgencyRank(urgency: ExceptionUrgency) {
  switch (urgency) {
    case "overdue":
      return 0;
    case "due":
      return 1;
    case "scheduled":
      return 2;
    case "unscheduled":
      return 3;
  }
}

function subjectKey(subject: WorkItem["subject"], id: string) {
  return `${subject}:${id}`;
}
