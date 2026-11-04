import type { AttemptRecord, AutomationDecision } from "@/lib/vob/automation/types";

export type AttemptAction =
  | { action: "apply" }
  | { action: "replay" }
  | { action: "conflict"; reason: "different_case" | "different_result" };

export function decisionFingerprint(vobCaseId: string, decision: AutomationDecision) {
  const eligibility = decision.outcome === "accepted" ? decision.eligibility : null;
  return [
    vobCaseId,
    decision.outcome,
    eligibility?.eligibilityStatus ?? "",
    eligibility?.effectiveOn ?? "",
    eligibility?.terminationOn ?? "",
    eligibility?.coverageStatusText ?? "",
    eligibility?.verificationSource ?? "",
    eligibility?.referenceNumber ?? "",
  ].join("\u001f");
}

export function resolveAttempt(
  existing: AttemptRecord | null,
  next: AttemptRecord,
): AttemptAction {
  if (
    !existing ||
    existing.organizationId !== next.organizationId ||
    existing.idempotencyKey !== next.idempotencyKey
  ) {
    return { action: "apply" };
  }
  if (existing.vobCaseId !== next.vobCaseId) {
    return { action: "conflict", reason: "different_case" };
  }
  if (existing.fingerprint !== next.fingerprint || existing.outcome !== next.outcome) {
    return { action: "conflict", reason: "different_result" };
  }
  return { action: "replay" };
}
