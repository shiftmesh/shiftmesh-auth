import { isCalendarDate } from "@/lib/patients/coverage";
import { proposeDocumentation } from "@/lib/prior-authorization/documentation/evaluate";
import type { DocumentIndicator } from "@/lib/prior-authorization/documentation/types";
import {
  AUTHORIZATION_MONITOR_ADAPTER_ID,
  AUTHORIZATION_MONITOR_RULES,
  type AuthorizationMonitorRule,
} from "@/lib/prior-authorization/monitoring/catalog";
import type { PacketEligibility } from "@/lib/prior-authorization/packet/types";
import { inquiryFromStoredCase, proposeRequirement } from "@/lib/prior-authorization/requirement/evaluate";

const CLOSED = {
  recordsApproval: false,
  extendsAuthorization: false,
  submitsReauthorization: false,
  changesUtilization: false,
  authorizesBilling: false,
} as const;

const TERMINAL_QUEUE = new Set(["approved", "partial_approval", "denied"]);
const PENDING_QUEUE = new Set(["submitted", "payer_review", "additional_information_requested"]);

export const AUTHORIZATION_STATUSES = [
  "approved",
  "denied",
  "pending",
  "expired",
  "exhausted",
  "unknown",
] as const;

export type AuthorizationStatus = (typeof AUTHORIZATION_STATUSES)[number];

export type AuthorizationSnapshot = {
  organizationId: string;
  id: string;
  caseCode: string;
  serviceName: string;
  procedureCode: string | null;
  serviceOn: string | null;
  payerName: string | null;
  planType: string | null;
  queueStatus: string;
  decision: {
    kind: "none" | "approved" | "partial_approval" | "denied";
    effectiveOn: string | null;
    expirationOn: string | null;
    approvedUnits: number;
  } | null;
  usedUnits: number | null;
  documentItems: readonly DocumentIndicator[] | null;
  eligibility: PacketEligibility;
};

export type ReauthorizationReadiness = "prepared" | "incomplete" | "unknown" | "not_applicable";

export type AuthorizationMonitor = {
  organizationId: string;
  caseCode: string;
  status: AuthorizationStatus;
  remainingUnits: number | null;
  expirationOn: string | null;
  ruleId: string | null;
  ruleVersion: string | null;
  evidenceReferences: readonly string[];
  reauthorization: ReauthorizationReadiness;
  attention: "automatic_follow_up" | "clinical_review" | null;
  evaluatedAt: string;
  adapterId: string;
  recordsApproval: false;
  extendsAuthorization: false;
  submitsReauthorization: false;
  changesUtilization: false;
  authorizesBilling: false;
  exceptions: readonly AuthorizationMonitorException[];
};

export type AuthorizationMonitorException = {
  issueKey: string;
  type: "expiration" | "utilization" | "authorization_conflict" | "missing_fact";
  nextAction:
    | "prepare_reauthorization"
    | "review_reauthorization"
    | "resolve_conflict"
    | "record_expiration"
    | "record_utilization";
  deadline: string | null;
  explanation: string;
  ruleId: string | null;
  ruleVersion: string | null;
  evidenceReferences: readonly string[];
};

export function monitorAuthorization(input: {
  authorization: AuthorizationSnapshot;
  boundOrganizationId: string;
  evaluatedAt: string;
}): AuthorizationMonitor {
  const authorization = input.authorization;
  const base = emptyMonitor(input.boundOrganizationId, authorization.caseCode, input.evaluatedAt);
  if (!input.boundOrganizationId || authorization.organizationId !== input.boundOrganizationId) {
    return { ...base, caseCode: "" };
  }

  const day = calendarDay(input.evaluatedAt);
  const payer = payerDecision(authorization.decision);
  const conflict = recordsConflict(authorization.queueStatus, payer);
  if (conflict || !day) {
    return {
      ...base,
      status: "unknown",
      exceptions: conflict
        ? [
            exception({
              issueKey: "authorization:conflict",
              type: "authorization_conflict",
              nextAction: "resolve_conflict",
              deadline: null,
              explanation:
                "The stored decision and queue status disagree. Remaining units were not calculated.",
            }),
          ]
        : [],
    };
  }

  if (!payer) {
    return {
      ...base,
      status: PENDING_QUEUE.has(authorization.queueStatus) ? "pending" : "unknown",
    };
  }
  if (payer.kind === "denied") {
    return { ...base, status: "denied" };
  }

  const rule = ruleFor(authorization.serviceName);
  const expirationOn = calendarOrNull(payer.expirationOn);
  const units = comparableUnits(payer.approvedUnits, authorization.usedUnits);
  const remainingUnits = units.comparable ? Math.max(0, units.approved - units.used) : null;
  const expired = expirationOn !== null && expirationOn < day;
  const daysRemaining = expirationOn ? daysUntil(day, expirationOn) : null;
  const expiring =
    !expired &&
    rule !== null &&
    daysRemaining !== null &&
    daysRemaining >= 0 &&
    daysRemaining <= rule.expirationWarningDays;
  const exhausted = units.comparable && remainingUnits !== null && remainingUnits <= 0;
  const nearLimit =
    !exhausted &&
    rule !== null &&
    remainingUnits !== null &&
    remainingUnits <= rule.remainingUnitWarning;

  const status: AuthorizationStatus = expired
    ? "expired"
    : exhausted
      ? "exhausted"
      : units.comparable && expirationOn !== null
        ? "approved"
        : "unknown";
  const candidate = expired || expiring || exhausted || nearLimit;
  const readiness = candidate
    ? reauthorizationReadiness(authorization, input.boundOrganizationId, input.evaluatedAt)
    : "not_applicable";
  const attention = candidate
    ? readiness === "prepared"
      ? "automatic_follow_up"
      : "clinical_review"
    : null;
  const followUpAction =
    readiness === "prepared" ? "prepare_reauthorization" : "review_reauthorization";
  const evidenceReferences = rule ? [rule.evidenceReference] : [];
  const exceptions: AuthorizationMonitorException[] = [];

  if (expired && expirationOn) {
    exceptions.push(
      exception({
        issueKey: "authorization:expired",
        type: "expiration",
        nextAction: followUpAction,
        deadline: expirationOn,
        explanation: "The stored authorization expiration date has passed.",
        rule,
        evidenceReferences,
      }),
    );
  } else if (expiring && expirationOn) {
    exceptions.push(
      exception({
        issueKey: "authorization:expiring",
        type: "expiration",
        nextAction: followUpAction,
        deadline: expirationOn,
        explanation: "The stored authorization expiration date is inside the monitoring window.",
        rule,
        evidenceReferences,
      }),
    );
  } else if (expirationOn === null) {
    exceptions.push(
      exception({
        issueKey: "authorization:expiration_missing",
        type: "missing_fact",
        nextAction: "record_expiration",
        deadline: null,
        explanation: "The approval has no expiration date. No authorization period was assumed.",
        rule,
        evidenceReferences,
      }),
    );
  }

  if (exhausted) {
    exceptions.push(
      exception({
        issueKey: "authorization:exhausted",
        type: "utilization",
        nextAction: followUpAction,
        deadline: null,
        explanation: "Approved units have been used. Remaining units are zero.",
        rule,
        evidenceReferences,
      }),
    );
  } else if (nearLimit) {
    exceptions.push(
      exception({
        issueKey: "authorization:near_limit",
        type: "utilization",
        nextAction: followUpAction,
        deadline: null,
        explanation: `Remaining units are ${remainingUnits}. That is inside the monitoring window.`,
        rule,
        evidenceReferences,
      }),
    );
  } else if (!units.comparable && units.reason === "missing") {
    exceptions.push(
      exception({
        issueKey: "authorization:utilization_missing",
        type: "missing_fact",
        nextAction: "record_utilization",
        deadline: null,
        explanation: "Utilization is not recorded. Remaining units are unknown.",
        rule,
        evidenceReferences,
      }),
    );
  } else if (!units.comparable) {
    exceptions.push(
      exception({
        issueKey: "authorization:utilization_unreliable",
        type: "authorization_conflict",
        nextAction: "resolve_conflict",
        deadline: null,
        explanation: "Approved units and utilization are not comparable. Remaining units are unknown.",
        rule,
        evidenceReferences,
      }),
    );
  }

  return {
    ...base,
    status,
    remainingUnits,
    expirationOn,
    ruleId: rule?.id ?? null,
    ruleVersion: rule?.version ?? null,
    evidenceReferences,
    reauthorization: readiness,
    attention,
    exceptions,
  };
}

function reauthorizationReadiness(
  authorization: AuthorizationSnapshot,
  boundOrganizationId: string,
  evaluatedAt: string,
): ReauthorizationReadiness {
  if (authorization.documentItems === null || authorization.eligibility.state === "unavailable") {
    return "unknown";
  }
  const requirement = proposeRequirement({
    boundOrganizationId,
    evaluatedAt,
    inquiry: inquiryFromStoredCase(authorization),
  });
  const documentation = proposeDocumentation({
    boundOrganizationId,
    evaluatedAt,
    inquiry: {
      organizationId: authorization.organizationId,
      serviceName: authorization.serviceName,
      procedureCode: authorization.procedureCode,
      serviceDate: authorization.serviceOn,
      documents: authorization.documentItems,
    },
  });
  if (requirement.exception || documentation.exception || documentation.readiness !== "complete") {
    return requirement.exception === "unknown" || documentation.exception === "unknown"
      ? "unknown"
      : "incomplete";
  }
  return "prepared";
}

function exception(input: {
  issueKey: string;
  type: AuthorizationMonitorException["type"];
  nextAction: AuthorizationMonitorException["nextAction"];
  deadline: string | null;
  explanation: string;
  rule?: AuthorizationMonitorRule | null;
  evidenceReferences?: readonly string[];
}): AuthorizationMonitorException {
  return {
    issueKey: input.issueKey,
    type: input.type,
    nextAction: input.nextAction,
    deadline: input.deadline,
    explanation: input.explanation,
    ruleId: input.rule?.id ?? null,
    ruleVersion: input.rule?.version ?? null,
    evidenceReferences: input.evidenceReferences ?? [],
  };
}

function emptyMonitor(organizationId: string, caseCode: string, evaluatedAt: string): AuthorizationMonitor {
  return {
    organizationId,
    caseCode,
    status: "unknown",
    remainingUnits: null,
    expirationOn: null,
    ruleId: null,
    ruleVersion: null,
    evidenceReferences: [],
    reauthorization: "not_applicable",
    attention: null,
    evaluatedAt,
    adapterId: AUTHORIZATION_MONITOR_ADAPTER_ID,
    exceptions: [],
    ...CLOSED,
  };
}

function payerDecision(decision: AuthorizationSnapshot["decision"]) {
  if (!decision || decision.kind === "none") return null;
  if (!Number.isInteger(decision.approvedUnits) || decision.approvedUnits < 0) return null;
  return decision;
}

function recordsConflict(queueStatus: string, payer: ReturnType<typeof payerDecision>) {
  if (!TERMINAL_QUEUE.has(queueStatus)) return false;
  if (!payer) return true;
  return queueStatus !== payer.kind;
}

function comparableUnits(approved: number, used: number | null) {
  if (!Number.isInteger(approved) || approved < 0) return { comparable: false as const, reason: "unreliable" };
  if (used === null) return { comparable: false as const, reason: "missing" };
  if (!Number.isInteger(used) || used < 0) return { comparable: false as const, reason: "unreliable" };
  return { comparable: true as const, approved, used };
}

function ruleFor(serviceName: string) {
  const name = serviceName.trim().toLocaleLowerCase();
  return AUTHORIZATION_MONITOR_RULES.find((rule) => rule.serviceName.toLocaleLowerCase() === name) ?? null;
}

function calendarDay(evaluatedAt: string) {
  const day = evaluatedAt.slice(0, 10);
  return isCalendarDate(day) ? day : null;
}

function calendarOrNull(value: string | null) {
  return value && isCalendarDate(value) ? value : null;
}

function daysUntil(from: string, until: string) {
  const start = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const end = Date.UTC(Number(until.slice(0, 4)), Number(until.slice(5, 7)) - 1, Number(until.slice(8, 10)));
  return Math.round((end - start) / 86_400_000);
}
