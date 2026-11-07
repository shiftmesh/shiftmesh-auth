import { isCalendarDate } from "@/lib/patients/coverage";
import { simulatedPayerRulesAdapter } from "@/lib/prior-authorization/requirement/catalog";
import type {
  PayerRequirementAdapter,
  PayerRequirementRule,
  RequirementInquiry,
  RequirementProposal,
} from "@/lib/prior-authorization/requirement/types";

const CLOSED = {
  authorizesBilling: false,
  recordsApproval: false,
  recordsSubmission: false,
} as const;

export function proposeRequirement(input: {
  inquiry: RequirementInquiry;
  boundOrganizationId: string;
  evaluatedAt: string;
  adapter?: PayerRequirementAdapter;
}): RequirementProposal {
  const adapter = input.adapter ?? simulatedPayerRulesAdapter;
  const inquiry = input.inquiry;
  if (!input.boundOrganizationId || inquiry.organizationId !== input.boundOrganizationId) {
    return proposal(input, adapter.id, {
      answer: "unknown",
      exception: "unknown",
      reason: "The inquiry is outside the signed-in organization.",
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: [],
    });
  }

  const missing = missingFields(inquiry);
  if (missing.length > 0) {
    return proposal(input, adapter.id, {
      answer: "unknown",
      exception: "incomplete",
      reason: `Required details are not recorded: ${missing.join(", ")}.`,
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: [],
    });
  }

  const rules = adapter.listRules();
  const keyed = rules.filter((rule) => sameServiceKey(rule, inquiry));
  const planMatched = keyed.filter((rule) => planMatches(rule, inquiry.planType));
  if (planMatched.length === 0) {
    if (blank(inquiry.planType) && keyed.some((rule) => !blank(rule.planType))) {
      return proposal(input, adapter.id, {
        answer: "unknown",
        exception: "incomplete",
        reason: "Plan type is not recorded, so a plan-specific rule cannot be chosen.",
        ruleId: null,
        ruleVersion: null,
        evidenceReferences: [],
      });
    }
    return proposal(input, adapter.id, {
      answer: "unknown",
      exception: "unknown",
      reason: "No simulated rule matches this payer, service, and procedure code.",
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: [],
    });
  }

  const current = planMatched.filter((rule) => coversDate(rule, inquiry.serviceDate!));
  if (current.length === 0) {
    return proposal(input, adapter.id, {
      answer: "unknown",
      exception: "outdated",
      reason: "Matching rules exist, but none are effective on the service date.",
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: planMatched.map((rule) => rule.evidenceReference),
    });
  }

  const answers = new Set(current.map((rule) => rule.answer));
  if (answers.size > 1) {
    return proposal(input, adapter.id, {
      answer: "unknown",
      exception: "conflicting",
      reason: "Current simulated rules disagree on whether prior authorization is required.",
      ruleId: null,
      ruleVersion: null,
      evidenceReferences: current.map((rule) => rule.evidenceReference),
    });
  }

  const chosen = [...current].sort(byLatestEffective)[0]!;
  const missingPrerequisites = chosen.prerequisites.filter(
    (item) => !inquiry.prerequisites.some((have) => normalize(have) === normalize(item)),
  );
  if (missingPrerequisites.length > 0) {
    return proposal(input, adapter.id, {
      answer: "unknown",
      exception: "incomplete",
      reason: `Documented prerequisites are not recorded: ${missingPrerequisites.join(", ")}.`,
      unmetPrerequisites: missingPrerequisites,
      ruleId: chosen.id,
      ruleVersion: chosen.version,
      evidenceReferences: [chosen.evidenceReference],
    });
  }

  return proposal(input, adapter.id, {
    answer: chosen.answer,
    exception: null,
    reason:
      chosen.answer === "required"
        ? "The current simulated rule says prior authorization is required."
        : "The current simulated rule says prior authorization is not required.",
    ruleId: chosen.id,
    ruleVersion: chosen.version,
    evidenceReferences: [chosen.evidenceReference],
  });
}

export function inquiryFromStoredCase(authorization: {
  organizationId: string;
  serviceName: string;
  payerName: string | null;
  planType: string | null;
  procedureCode?: string | null;
  serviceOn?: string | null;
}): RequirementInquiry {
  return {
    organizationId: authorization.organizationId,
    payerName: authorization.payerName,
    planType: authorization.planType,
    serviceName: authorization.serviceName,
    procedureCode: authorization.procedureCode ?? null,
    serviceDate: authorization.serviceOn ?? null,
    prerequisites: [],
  };
}

export function staffRequirementExceptions(proposals: readonly RequirementProposal[]) {
  return proposals.filter((item) => item.exception !== null);
}

function proposal(
  input: { inquiry: RequirementInquiry; boundOrganizationId: string; evaluatedAt: string },
  adapterId: string,
  fields: Omit<
    RequirementProposal,
    | "organizationId"
    | "evaluatedAt"
    | "adapterId"
    | "unmetPrerequisites"
    | "authorizesBilling"
    | "recordsApproval"
    | "recordsSubmission"
  > & { unmetPrerequisites?: readonly string[] },
): RequirementProposal {
  return {
    organizationId: input.boundOrganizationId,
    evaluatedAt: input.evaluatedAt,
    adapterId,
    ...CLOSED,
    ...fields,
    unmetPrerequisites: fields.unmetPrerequisites ?? [],
  };
}

function missingFields(inquiry: RequirementInquiry) {
  const missing: string[] = [];
  if (blank(inquiry.payerName)) missing.push("payer");
  if (blank(inquiry.serviceName)) missing.push("service");
  if (blank(inquiry.procedureCode)) missing.push("procedure code");
  if (!inquiry.serviceDate || !isCalendarDate(inquiry.serviceDate)) missing.push("service date");
  return missing;
}

function sameServiceKey(rule: PayerRequirementRule, inquiry: RequirementInquiry) {
  return (
    normalize(rule.payerName) === normalize(inquiry.payerName) &&
    normalize(rule.serviceName) === normalize(inquiry.serviceName) &&
    normalizeCode(rule.procedureCode) === normalizeCode(inquiry.procedureCode)
  );
}

function planMatches(rule: PayerRequirementRule, planType: string | null) {
  if (blank(rule.planType)) return true;
  if (blank(planType)) return false;
  return normalize(rule.planType) === normalize(planType);
}

function coversDate(rule: PayerRequirementRule, serviceDate: string) {
  if (serviceDate < rule.effectiveOn) return false;
  if (rule.expiresOn && serviceDate > rule.expiresOn) return false;
  return true;
}

function byLatestEffective(left: PayerRequirementRule, right: PayerRequirementRule) {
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

function blank(value: string | null | undefined) {
  return !value || value.trim().length === 0;
}
