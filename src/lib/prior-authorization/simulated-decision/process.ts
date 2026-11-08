import { isCalendarDate } from "@/lib/patients/coverage";
import { REQUEST_LOCAL_DEDUPLICATION_NOTICE } from "@/lib/prior-authorization/simulated-decision/notices";

/** Fictional payer responses only. Nothing here is written to a stored decision. */
export const SIMULATED_DECISION_ADAPTER_ID = "simulated-payer-decisions";
export const SIMULATED_DECISION_MODEL_VERSION = "2026.1";

export { REQUEST_LOCAL_DEDUPLICATION_NOTICE };
const SIMULATED_SOURCE = "simulated-payer";
const OPAQUE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const CASE_CODE = /^PA-[0-9]+$/;
const CASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROCEDURE = /^[A-Z0-9]{4,5}$/;
const RECEIVED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

const CLOSED = {
  authorizesTreatment: false,
  authorizesBilling: false,
  recordsStoredDecision: false,
  submitsToPayer: false,
} as const;

export const SIMULATED_OUTCOMES = [
  "approved",
  "denied",
  "pending",
  "additional_information",
  "unknown",
] as const;

export type SimulatedOutcome = (typeof SIMULATED_OUTCOMES)[number];

export type KnownAuthorizationCase = {
  id: string;
  caseCode: string;
  organizationId: string;
};

export type SimulatedLedgerEntry = {
  responseId: string;
  fingerprint: string;
  organizationId: string;
  caseId: string;
  caseCode: string;
  sequence: number;
  outcome: SimulatedOutcome;
  serviceName: string | null;
  procedureCode: string | null;
  effectiveOn: string | null;
  expirationOn: string | null;
  approvedUnits: number | null;
  provenanceReference: string;
};

export type SimulatedDecision = SimulatedLedgerEntry & {
  adapterId: typeof SIMULATED_DECISION_ADAPTER_ID;
  modelVersion: typeof SIMULATED_DECISION_MODEL_VERSION;
  evaluatedAt: string;
  disposition: "accepted" | "replay";
  authorizesTreatment: false;
  authorizesBilling: false;
  recordsStoredDecision: false;
  submitsToPayer: false;
};

export type SimulatedQuarantine = {
  responseId: string | null;
  caseCode: string | null;
  reason:
    | "malformed"
    | "missing_facts"
    | "cross_organization"
    | "unknown_case"
    | "replay_conflict"
    | "out_of_order"
    | "not_durable"
    | "conflicting_decision"
    | "unreliable_units";
  explanation: string;
};

export type SimulatedDecisionException = {
  caseId: string;
  caseCode: string;
  issueKey: string;
  explanation: string;
};

export type SimulatedProcessingResult = {
  decisions: readonly SimulatedDecision[];
  quarantined: readonly SimulatedQuarantine[];
  exceptions: readonly SimulatedDecisionException[];
  replays: readonly string[];
  ledger: readonly SimulatedLedgerEntry[];
  deduplicationScope: "request" | "unavailable";
  authorizesTreatment: false;
  authorizesBilling: false;
  recordsStoredDecision: false;
  submitsToPayer: false;
};

type ParsedResponse = {
  responseId: string;
  organizationId: string;
  caseId: string;
  caseCode: string;
  sequence: number;
  receivedAt: string;
  outcome: SimulatedOutcome;
  serviceName: string | null;
  procedureCode: string | null;
  effectiveOn: string | null;
  expirationOn: string | null;
  approvedUnits: number | null;
  provenanceReference: string;
};

export function processSimulatedPayerResponses(input: {
  boundOrganizationId: string;
  evaluatedAt: string;
  knownCases: readonly KnownAuthorizationCase[];
  responses: readonly unknown[];
  ledger?: readonly SimulatedLedgerEntry[];
  mode?: "request_deduplication" | "payer_ingestion";
  durableReplay?: boolean;
}): SimulatedProcessingResult {
  if (input.mode === "payer_ingestion" || input.durableReplay === true) {
    return {
      decisions: [],
      quarantined: [
        {
          responseId: null,
          caseCode: null,
          reason: "not_durable",
          explanation:
            "Durable payer-decision ingestion is not available. No response was accepted.",
        },
      ],
      exceptions: [
        {
          caseId: "boundary",
          caseCode: "Simulated response",
          issueKey: "simulated:not_durable",
          explanation:
            "Durable payer-decision ingestion is not available. No response was accepted.",
        },
      ],
      replays: [],
      ledger: [],
      deduplicationScope: "unavailable",
      ...CLOSED,
    };
  }
  const ledger = [...(input.ledger ?? [])];
  const quarantined: SimulatedQuarantine[] = [];
  const replays = new Set<string>();
  const known = new Map(
    input.knownCases
      .filter((item) => item.organizationId === input.boundOrganizationId)
      .map((item) => [`${item.id}:${item.caseCode}`, item]),
  );

  const parsed: ParsedResponse[] = [];
  for (const raw of input.responses) {
    const result = parseResponse(raw);
    if (!result.ok) {
      quarantined.push({
        responseId: result.responseId,
        caseCode: null,
        reason: "malformed",
        explanation: "The simulated response is malformed and was not interpreted.",
      });
      continue;
    }
    parsed.push(result.response);
  }
  parsed.sort((left, right) => {
    if (left.caseId !== right.caseId) return left.caseId.localeCompare(right.caseId);
    if (left.sequence !== right.sequence) return left.sequence - right.sequence;
    return left.responseId.localeCompare(right.responseId);
  });

  for (const response of parsed) {
    if (response.organizationId !== input.boundOrganizationId) {
      quarantined.push({
        responseId: response.responseId,
        caseCode: null,
        reason: "cross_organization",
        explanation: "The simulated response is outside the signed-in organization.",
      });
      continue;
    }
    if (!known.has(`${response.caseId}:${response.caseCode}`)) {
      quarantined.push({
        responseId: response.responseId,
        caseCode: response.caseCode,
        reason: "unknown_case",
        explanation: "The authorization case was not found in this organization.",
      });
      continue;
    }
    const fingerprint = responseFingerprint(response);
    const existing = ledger.find((item) => item.responseId === response.responseId);
    if (existing) {
      if (
        existing.fingerprint === fingerprint &&
        existing.organizationId === response.organizationId &&
        existing.caseId === response.caseId
      ) {
        replays.add(response.responseId);
        continue;
      }
      quarantined.push({
        responseId: response.responseId,
        caseCode: response.caseCode,
        reason: "replay_conflict",
        explanation:
          "This response identifier was already used for a different result in this request. That is not durable idempotency.",
      });
      continue;
    }
    const accepted = ledger.filter((item) => item.caseId === response.caseId);
    const highest = accepted.reduce((max, item) => Math.max(max, item.sequence), 0);
    if (response.sequence < highest) {
      quarantined.push({
        responseId: response.responseId,
        caseCode: response.caseCode,
        reason: "out_of_order",
        explanation: "The simulated response is older than one already accepted for this case.",
      });
      continue;
    }
    if (accepted.some((item) => item.sequence === response.sequence && item.outcome !== response.outcome)) {
      quarantined.push({
        responseId: response.responseId,
        caseCode: response.caseCode,
        reason: "conflicting_decision",
        explanation: "Another simulated response at the same sequence has a different outcome.",
      });
      continue;
    }
    const facts = approvalFacts(response);
    if (!facts.ok) {
      quarantined.push({
        responseId: response.responseId,
        caseCode: response.caseCode,
        reason: facts.reason,
        explanation: facts.explanation,
      });
      continue;
    }
    ledger.push({
      responseId: response.responseId,
      fingerprint,
      organizationId: response.organizationId,
      caseId: response.caseId,
      caseCode: response.caseCode,
      sequence: response.sequence,
      outcome: response.outcome,
      serviceName: facts.serviceName,
      procedureCode: facts.procedureCode,
      effectiveOn: facts.effectiveOn,
      expirationOn: facts.expirationOn,
      approvedUnits: facts.approvedUnits,
      provenanceReference: response.provenanceReference,
    });
  }

  const current = currentDecisions(ledger);
  return {
    decisions: current.map((entry) => ({
      ...entry,
      adapterId: SIMULATED_DECISION_ADAPTER_ID,
      modelVersion: SIMULATED_DECISION_MODEL_VERSION,
      evaluatedAt: input.evaluatedAt,
      disposition: replays.has(entry.responseId) ? "replay" : "accepted",
      ...CLOSED,
    })),
    quarantined,
    exceptions: [
      ...current.flatMap((entry) => staffException(entry)),
      ...quarantined.flatMap((item) => quarantineException(item)),
    ],
    replays: [...replays],
    ledger,
    deduplicationScope: "request",
    ...CLOSED,
  };
}

function parseResponse(
  raw: unknown,
): { ok: true; response: ParsedResponse } | { ok: false; responseId: string | null } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, responseId: null };
  const record = raw as Record<string, unknown>;
  const responseId = typeof record.responseId === "string" ? record.responseId.trim() : "";
  const organizationId = typeof record.organizationId === "string" ? record.organizationId.trim() : "";
  const caseId = typeof record.caseId === "string" ? record.caseId.trim() : "";
  const caseCode = typeof record.caseCode === "string" ? record.caseCode.trim().toUpperCase() : "";
  const receivedAt = typeof record.receivedAt === "string" ? record.receivedAt.trim() : "";
  const outcome = typeof record.outcome === "string" ? record.outcome.trim() : "";
  const provenance = record.provenance;
  const provenanceRecord =
    provenance && typeof provenance === "object" && !Array.isArray(provenance)
      ? (provenance as Record<string, unknown>)
      : null;
  const source = typeof provenanceRecord?.source === "string" ? provenanceRecord.source.trim() : "";
  const reference =
    typeof provenanceRecord?.reference === "string" ? provenanceRecord.reference.trim() : "";
  const sequence = record.sequence;
  if (
    !OPAQUE.test(responseId) ||
    !CASE_ID.test(organizationId) ||
    !CASE_ID.test(caseId) ||
    !CASE_CODE.test(caseCode) ||
    !Number.isInteger(sequence) ||
    (sequence as number) < 1 ||
    (sequence as number) > 100000 ||
    !RECEIVED_AT.test(receivedAt) ||
    !SIMULATED_OUTCOMES.includes(outcome as SimulatedOutcome) ||
    source !== SIMULATED_SOURCE ||
    !OPAQUE.test(reference)
  ) {
    return { ok: false, responseId: OPAQUE.test(responseId) ? responseId : null };
  }
  const optionalText = (value: unknown) => {
    if (value === null || value === undefined || value === "") return null;
    return typeof value === "string" ? value.trim() : undefined;
  };
  const serviceName = optionalText(record.serviceName);
  const procedureCode = optionalText(record.procedureCode);
  const effectiveOn = optionalText(record.effectiveOn);
  const expirationOn = optionalText(record.expirationOn);
  if (
    serviceName === undefined ||
    procedureCode === undefined ||
    effectiveOn === undefined ||
    expirationOn === undefined
  ) {
    return { ok: false, responseId };
  }
  let approvedUnits: number | null = null;
  if (record.approvedUnits !== null && record.approvedUnits !== undefined && record.approvedUnits !== "") {
    if (typeof record.approvedUnits !== "number" || !Number.isInteger(record.approvedUnits)) {
      return { ok: false, responseId };
    }
    approvedUnits = record.approvedUnits;
  }
  return {
    ok: true,
    response: {
      responseId,
      organizationId,
      caseId,
      caseCode,
      sequence: sequence as number,
      receivedAt,
      outcome: outcome as SimulatedOutcome,
      serviceName,
      procedureCode,
      effectiveOn,
      expirationOn,
      approvedUnits,
      provenanceReference: reference,
    },
  };
}

function approvalFacts(response: ParsedResponse):
  | {
      ok: true;
      serviceName: string | null;
      procedureCode: string | null;
      effectiveOn: string | null;
      expirationOn: string | null;
      approvedUnits: number | null;
    }
  | { ok: false; reason: SimulatedQuarantine["reason"]; explanation: string } {
  const procedureCode =
    response.procedureCode === null ? null : PROCEDURE.test(response.procedureCode) ? response.procedureCode : undefined;
  const effectiveOn = calendarOrInvalid(response.effectiveOn);
  const expirationOn = calendarOrInvalid(response.expirationOn);
  if (procedureCode === undefined || effectiveOn === undefined || expirationOn === undefined) {
    return {
      ok: false,
      reason: "malformed",
      explanation: "A supplied decision fact is not valid and was not interpreted.",
    };
  }
  if (
    effectiveOn &&
    expirationOn &&
    expirationOn < effectiveOn
  ) {
    return {
      ok: false,
      reason: "malformed",
      explanation: "The expiration date is earlier than the effective date.",
    };
  }
  if (response.approvedUnits !== null && response.approvedUnits < 0) {
    return {
      ok: false,
      reason: "unreliable_units",
      explanation: "Approved units are not a whole number of zero or more.",
    };
  }
  if (response.outcome === "denied" && response.approvedUnits !== null && response.approvedUnits !== 0) {
    return {
      ok: false,
      reason: "conflicting_decision",
      explanation: "A denial cannot carry approved units.",
    };
  }
  if (response.outcome === "approved") {
    if (
      !response.serviceName ||
      !procedureCode ||
      !effectiveOn ||
      !expirationOn ||
      response.approvedUnits === null
    ) {
      return {
        ok: false,
        reason: "missing_facts",
        explanation: "The simulated approval is missing a required decision fact. No detail was invented.",
      };
    }
  }
  return {
    ok: true,
    serviceName: response.serviceName,
    procedureCode,
    effectiveOn,
    expirationOn,
    approvedUnits: response.approvedUnits,
  };
}

function currentDecisions(ledger: readonly SimulatedLedgerEntry[]) {
  const byCase = new Map<string, SimulatedLedgerEntry>();
  for (const entry of ledger) {
    const current = byCase.get(entry.caseId);
    if (!current || entry.sequence > current.sequence) byCase.set(entry.caseId, entry);
  }
  return [...byCase.values()].sort((left, right) => left.caseCode.localeCompare(right.caseCode));
}

function staffException(entry: SimulatedLedgerEntry): SimulatedDecisionException[] {
  if (entry.outcome === "approved" || entry.outcome === "pending") return [];
  const explanation =
    entry.outcome === "denied"
      ? "The simulated response is a denial. It does not authorize treatment or billing."
      : entry.outcome === "additional_information"
        ? "The simulated payer requested additional information."
        : "The simulated response is unknown. Unknown is not an approval.";
  return [
    {
      caseId: entry.caseId,
      caseCode: entry.caseCode,
      issueKey: `simulated:${entry.outcome}`,
      explanation,
    },
  ];
}

function quarantineException(item: SimulatedQuarantine): SimulatedDecisionException[] {
  if (item.reason === "cross_organization") return [];
  return [
    {
      caseId: item.responseId ?? "quarantine",
      caseCode: item.caseCode ?? "Simulated response",
      issueKey: `simulated:${item.reason}`,
      explanation: item.explanation,
    },
  ];
}

function responseFingerprint(response: ParsedResponse) {
  return [
    response.organizationId,
    response.caseId,
    response.caseCode,
    String(response.sequence),
    response.receivedAt,
    response.outcome,
    response.serviceName ?? "",
    response.procedureCode ?? "",
    response.effectiveOn ?? "",
    response.expirationOn ?? "",
    response.approvedUnits === null ? "" : String(response.approvedUnits),
    response.provenanceReference,
  ].join("\u001f");
}

function calendarOrInvalid(value: string | null) {
  if (value === null) return null;
  return isCalendarDate(value) ? value : undefined;
}
