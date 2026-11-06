import { workerScopeAllows } from "@/lib/vob/automation/access";
import { automationAuditMetadata, automationEvidence, sanitizeEvidencePayload } from "@/lib/vob/automation/audit";
import {
  decisionFingerprint,
  isOpaqueTransactionId,
  resolveAttempt,
} from "@/lib/vob/automation/idempotency";
import { mapSimulatedResponse } from "@/lib/vob/automation/map-response";
import { classifyEligibilityResponse } from "@/lib/vob/automation/rules";
import { inquireSimulatedPayer } from "@/lib/vob/automation/simulated-payer";
import type { AttemptRecord, EligibilityInquiry } from "@/lib/vob/automation/types";

export type AutomationEvaluation = {
  access: "allowed" | "outside_worker_scope";
  attempt: "apply" | "replay" | "conflict" | "not_run";
  updateCase: boolean;
  checklist: "complete" | null;
  audit: ReturnType<typeof automationAuditMetadata> | null;
  evidence: ReturnType<typeof automationEvidence> | null;
  decision: ReturnType<typeof classifyEligibilityResponse> | null;
  attemptRecord: AttemptRecord | null;
};

export function evaluateAutomatedEligibility(input: {
  inquiry: EligibilityInquiry;
  receivedAt: string;
  scope: readonly string[];
  existingAttempt: AttemptRecord | null;
}): AutomationEvaluation {
  const scopeDecision = workerScopeAllows(input.scope, input.inquiry.organizationId);
  if (!scopeDecision.ok) {
    return {
      access: "outside_worker_scope",
      attempt: "not_run",
      updateCase: false,
      checklist: null,
      audit: null,
      evidence: null,
      decision: null,
      attemptRecord: null,
    };
  }

  if (!isOpaqueTransactionId(input.inquiry.transactionId)) {
    return deniedInquiry();
  }

  const response = inquireSimulatedPayer(input.inquiry, input.receivedAt);
  const decision = classifyEligibilityResponse(response, mapSimulatedResponse(response));
  const attemptRecord: AttemptRecord = {
    organizationId: input.inquiry.organizationId,
    vobCaseId: input.inquiry.vobCaseId,
    idempotencyKey: input.inquiry.transactionId,
    fingerprint: decisionFingerprint(input.inquiry.vobCaseId, decision),
    outcome: decision.outcome,
  };
  const attempt = resolveAttempt(input.existingAttempt, attemptRecord);
  const updateCase = attempt.action === "apply" && decision.outcome === "accepted";
  return {
    access: "allowed",
    attempt: attempt.action,
    updateCase,
    checklist: updateCase ? decision.checklist : null,
    audit: attempt.action === "apply" ? automationAuditMetadata(decision) : null,
    evidence:
      attempt.action === "apply"
        ? (sanitizeEvidencePayload(automationEvidence(response, decision)) as ReturnType<
            typeof automationEvidence
          >)
        : null,
    decision,
    attemptRecord,
  };
}

function deniedInquiry(): AutomationEvaluation {
  return {
    access: "allowed",
    attempt: "not_run",
    updateCase: false,
    checklist: null,
    audit: null,
    evidence: null,
    decision: null,
    attemptRecord: null,
  };
}
