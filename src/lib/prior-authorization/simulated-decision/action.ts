"use server";

import { getOperatorContext } from "@/lib/auth/membership";
import { monitorAuthorization } from "@/lib/prior-authorization/monitoring/monitor";
import { describeAuthorizationUse } from "@/lib/prior-authorization/monitoring/presentation";
import { getOrganizationPriorAuthorization } from "@/lib/prior-authorization/read";
import {
  processSimulatedPayerResponses,
  type SimulatedDecision,
  type SimulatedDecisionException,
  type SimulatedQuarantine,
} from "@/lib/prior-authorization/simulated-decision/process";

export type SimulatedDecisionActionResult =
  | { status: "restricted" | "unauthenticated" | "not-found" | "error" }
  | {
      status: "ok";
      decisions: readonly SimulatedDecision[];
      quarantined: readonly SimulatedQuarantine[];
      exceptions: readonly SimulatedDecisionException[];
      storedAuthorizationLabel: string;
      storedNotice: string;
    };

export async function processSimulatedDecisionAction(
  _previous: SimulatedDecisionActionResult | null,
  formData: FormData,
): Promise<SimulatedDecisionActionResult> {
  const access = await getOperatorContext();
  if (access.status === "unauthenticated") return { status: "unauthenticated" };
  if (access.status !== "ok" || access.operator.role === "scheduler") return { status: "restricted" };

  const caseCode = text(formData, "caseCode");
  const loaded = await getOrganizationPriorAuthorization(caseCode);
  if (loaded.status === "not-found") return { status: "not-found" };
  if (loaded.status !== "ok") return { status: "error" };

  const processed = processSimulatedPayerResponses({
    mode: "request_deduplication",
    boundOrganizationId: access.operator.organizationId,
    evaluatedAt: new Date().toISOString(),
    knownCases: [
      {
        id: loaded.authorization.id,
        caseCode: loaded.authorization.caseCode,
        organizationId: loaded.authorization.organizationId,
      },
    ],
    responses: [
      {
        responseId: text(formData, "responseId"),
        organizationId: access.operator.organizationId,
        caseId: loaded.authorization.id,
        caseCode: loaded.authorization.caseCode,
        sequence: numberOrBlank(formData, "sequence"),
        receivedAt: text(formData, "receivedAt"),
        outcome: text(formData, "outcome"),
        serviceName: text(formData, "serviceName"),
        procedureCode: text(formData, "procedureCode"),
        effectiveOn: text(formData, "effectiveOn"),
        expirationOn: text(formData, "expirationOn"),
        approvedUnits: numberOrBlank(formData, "approvedUnits"),
        provenance: { source: "simulated-payer", reference: text(formData, "reference") },
      },
    ],
  });
  const stored = monitorAuthorization({
    boundOrganizationId: loaded.authorization.organizationId,
    evaluatedAt: new Date().toISOString(),
    authorization: loaded.authorization,
  });
  const use = describeAuthorizationUse(stored, "not_required");
  return {
    status: "ok",
    decisions: processed.decisions,
    quarantined: processed.quarantined,
    exceptions: processed.exceptions,
    storedAuthorizationLabel: use.authorizationLabel,
    storedNotice: use.notice,
  };
}

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function numberOrBlank(formData: FormData, key: string) {
  const value = text(formData, key);
  if (!value) return null;
  if (!/^\d+$/.test(value)) return value;
  return Number(value);
}
