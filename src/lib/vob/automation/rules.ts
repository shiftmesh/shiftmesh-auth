import type { NormalizedEligibility } from "@/lib/vob/eligibility";
import type { MapResult } from "@/lib/vob/automation/map-response";
import type { AutomationDecision, SimulatedEligibilityResponse } from "@/lib/vob/automation/types";

/**
 * A verified active or inactive benefit with a source and effective date can be
 * stored. Pending, unknown, incomplete, unreliable, and rejected responses do
 * not complete the checklist and do not supply eligibility columns.
 */
export function classifyEligibilityResponse(
  response: SimulatedEligibilityResponse,
  mapped: MapResult,
): AutomationDecision {
  if (response.body.kind === "reject") {
    if (response.body.retryable) {
      return hold("retryable", `Payer response was ${response.body.reason}`);
    }
    return hold("human_review", `Payer rejected the inquiry: ${response.body.reason}`);
  }

  if (response.body.kind === "unrecognized_policy") {
    return hold("human_review", "No simulated payer record exists for this policy");
  }

  if (!mapped.ok) {
    return hold("human_review", `Payer response could not be mapped: ${mapped.reason}`);
  }

  const benefit = response.body;
  if (benefit.confidence !== "verified") {
    return hold("human_review", `Payer confidence was ${benefit.confidence}`);
  }

  if (benefit.benefitStatus === "pending" || benefit.benefitStatus === "unknown") {
    return hold("human_review", `Payer benefit status was ${benefit.benefitStatus}`);
  }

  if (mapped.eligibility.eligibilityStatus !== benefit.benefitStatus) {
    return hold("human_review", "Mapped status did not match the payer benefit status");
  }

  if (!mapped.eligibility.verificationSource || !mapped.eligibility.effectiveOn) {
    return hold("human_review", "Verified coverage is missing a source or effective date");
  }

  return {
    outcome: "accepted",
    reason: "Payer response was verified and complete",
    checklist: "complete",
    eligibility: mapped.eligibility,
  };
}

function hold(
  outcome: "retryable" | "human_review",
  reason: string,
): AutomationDecision {
  return {
    outcome,
    reason,
    checklist: null,
    eligibility: null,
  };
}

export function acceptedEligibility(decision: AutomationDecision): NormalizedEligibility | null {
  if (decision.outcome !== "accepted") {
    return null;
  }
  return decision.eligibility;
}
