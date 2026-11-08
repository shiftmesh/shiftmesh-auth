import { getOperatorContext } from "@/lib/auth/membership";
import {
  PA_CASE_COLUMNS,
  PA_COVERAGE_FACT_COLUMNS,
  PA_DECISION_COLUMNS,
  PA_DOCUMENT_FACT_COLUMNS,
  PA_LIST_LIMIT,
  PA_PATIENT_COLUMNS,
  PA_UTILIZATION_COLUMNS,
  canonicalPaCode,
  interpretPaQueue,
  UNAVAILABLE_ELIGIBILITY,
  type PaCaseReadResult,
  type PaQueueCase,
  type PaQueueReadResult,
} from "@/lib/prior-authorization/model";
import { interpretDocumentRows } from "@/lib/prior-authorization/documentation/indicators";
import { readRows } from "@/lib/read-retry";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Server-only prior authorization reads for the signed-in organization.
 * Uses the cookie session and publishable key. No service-role client and no writes.
 * Selects omit authorization numbers, member identifiers, and clinical notes.
 */

type Access =
  | { status: "ok"; organizationId: string }
  | { status: "restricted" }
  | { status: "error" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

async function resolvePaAccess(): Promise<Access> {
  const lookup = await getOperatorContext();
  if (lookup.status !== "ok") {
    return { status: lookup.status };
  }
  if (lookup.operator.role === "scheduler") {
    return { status: "restricted" };
  }
  return { status: "ok", organizationId: lookup.operator.organizationId };
}

async function openPaClient() {
  try {
    return await createServerSupabaseClient();
  } catch {
    return null;
  }
}

export async function listOrganizationPriorAuthorizations(): Promise<PaQueueReadResult> {
  const access = await resolvePaAccess();
  if (access.status !== "ok") {
    return { status: access.status };
  }

  const supabase = await openPaClient();
  if (!supabase) {
    return { status: "error" };
  }

  const cases = await readRows(() =>
    supabase
      .from("prior_authorization_cases")
      .select(PA_CASE_COLUMNS, { count: "exact" })
      .eq("organization_id", access.organizationId)
      .order("case_code", { ascending: true })
      .limit(PA_LIST_LIMIT),
  );

  if (cases.error || !Array.isArray(cases.data) || cases.count === null) {
    return { status: "error", attempts: cases.attempts, transient: cases.transient };
  }

  const patientIds = uniqueIds(cases.data, "patient_id");
  const caseIds = uniqueIds(cases.data, "id");
  const emptyRead = Promise.resolve({
    data: [] as unknown[],
    error: false,
    attempts: 0,
    transient: false,
    count: 0,
  });
  const [patients, decisions, utilization] = await Promise.all([
    patientIds.length === 0
      ? emptyRead
      : readRows(() =>
          supabase
            .from("patients")
            .select(PA_PATIENT_COLUMNS)
            .eq("organization_id", access.organizationId)
            .in("id", patientIds),
        ),
    caseIds.length === 0
      ? emptyRead
      : readRows(() =>
          supabase
            .from("pa_decisions")
            .select(PA_DECISION_COLUMNS)
            .eq("organization_id", access.organizationId)
            .is("superseded_at", null)
            .in("prior_authorization_case_id", caseIds),
        ),
    caseIds.length === 0
      ? emptyRead
      : readRows(() =>
          supabase
            .from("pa_utilization")
            .select(PA_UTILIZATION_COLUMNS)
            .eq("organization_id", access.organizationId)
            .in("prior_authorization_case_id", caseIds),
        ),
  ]);

  const failedRead = [patients, decisions, utilization].find((result) => result.error);
  if (failedRead) {
    return { status: "error", attempts: failedRead.attempts, transient: failedRead.transient };
  }

  const interpreted = interpretPaQueue({
    organizationId: access.organizationId,
    cases: cases.data,
    patients: patients.data,
    decisions: decisions.data,
    utilization: utilization.data,
    truncated: cases.count > cases.data.length,
  });
  if (!interpreted.ok) {
    return { status: "error" };
  }

  return {
    status: "ok",
    cases: await attachDocumentFacts(
      supabase,
      access.organizationId,
      await attachCoverageFacts(supabase, access.organizationId, interpreted.cases),
    ),
    truncated: cases.count > cases.data.length,
  };
}

export async function getOrganizationPriorAuthorization(
  rawCode: string,
): Promise<PaCaseReadResult> {
  const caseCode = canonicalPaCode(rawCode);
  if (!caseCode) {
    return { status: "not-found" };
  }

  const access = await resolvePaAccess();
  if (access.status !== "ok") {
    return { status: access.status };
  }

  const supabase = await openPaClient();
  if (!supabase) {
    return { status: "error" };
  }

  const caseRow = await readRows(() =>
    supabase
      .from("prior_authorization_cases")
      .select(PA_CASE_COLUMNS)
      .eq("organization_id", access.organizationId)
      .eq("case_code", caseCode)
      .maybeSingle(),
  );

  if (caseRow.error) {
    return { status: "error" };
  }
  if (!caseRow.data) {
    return { status: "not-found" };
  }

  const patientId = textField(caseRow.data, "patient_id");
  const caseId = textField(caseRow.data, "id");
  if (!patientId || !caseId) {
    return { status: "error" };
  }

  const [patient, decisions, utilization] = await Promise.all([
    readRows(() =>
      supabase
        .from("patients")
        .select(PA_PATIENT_COLUMNS)
        .eq("organization_id", access.organizationId)
        .eq("id", patientId)
        .maybeSingle(),
    ),
    readRows(() =>
      supabase
        .from("pa_decisions")
        .select(PA_DECISION_COLUMNS)
        .eq("organization_id", access.organizationId)
        .eq("prior_authorization_case_id", caseId)
        .is("superseded_at", null),
    ),
    readRows(() =>
      supabase
        .from("pa_utilization")
        .select(PA_UTILIZATION_COLUMNS)
        .eq("organization_id", access.organizationId)
        .eq("prior_authorization_case_id", caseId),
    ),
  ]);

  if (patient.error || decisions.error || utilization.error) {
    return { status: "error" };
  }

  const interpreted = interpretPaQueue({
    organizationId: access.organizationId,
    cases: [caseRow.data],
    patients: patient.data ? [patient.data] : [],
    decisions: decisions.data ?? [],
    utilization: utilization.data ?? [],
    truncated: false,
  });
  if (!interpreted.ok || interpreted.cases.length !== 1) {
    return { status: "error" };
  }

  const [authorization] = await attachDocumentFacts(
    supabase,
    access.organizationId,
    await attachCoverageFacts(supabase, access.organizationId, interpreted.cases),
  );
  if (!authorization) {
    return { status: "error" };
  }
  return { status: "ok", authorization };
}

async function attachDocumentFacts(
  supabase: NonNullable<Awaited<ReturnType<typeof openPaClient>>>,
  organizationId: string,
  cases: PaQueueCase[],
) {
  if (cases.length === 0) return cases;
  const caseIds = cases.map((item) => item.id);
  const documents = await readRows(() =>
    supabase
      .from("pa_document_items")
      .select(PA_DOCUMENT_FACT_COLUMNS)
      .eq("organization_id", organizationId)
      .in("prior_authorization_case_id", caseIds),
  );
  const interpreted = interpretDocumentRows({
    organizationId,
    failed: Boolean(documents.error),
    rows: documents.data,
  });
  const documentRead = {
    attempts: documents.attempts,
    unavailable: !interpreted.ok,
    transient: !interpreted.ok && documents.transient,
  };
  if (!interpreted.ok) {
    return cases.map((item) => ({ ...item, documentItems: null, documentRead }));
  }
  return cases.map((item) => ({
    ...item,
    documentItems: interpreted.byCase.get(item.id) ?? [],
    documentRead,
  }));
}

async function attachCoverageFacts(
  supabase: NonNullable<Awaited<ReturnType<typeof openPaClient>>>,
  organizationId: string,
  cases: PaQueueCase[],
) {
  const coverageIds = [
    ...new Set(cases.flatMap((item) => (item.coverageId ? [item.coverageId] : []))),
  ];
  if (coverageIds.length === 0) {
    return cases.map((item) => ({
      ...item,
      eligibility: UNAVAILABLE_ELIGIBILITY,
      eligibilityRead: { attempts: 0, unavailable: true, transient: false },
    }));
  }
  const coverages = await readRows(() =>
    supabase
      .from("insurance_coverages")
      .select(PA_COVERAGE_FACT_COLUMNS)
      .eq("organization_id", organizationId)
      .in("id", coverageIds),
  );
  if (coverages.error || !Array.isArray(coverages.data)) {
    return cases.map((item) => ({
      ...item,
      eligibility: UNAVAILABLE_ELIGIBILITY,
      eligibilityRead: {
        attempts: coverages.attempts,
        unavailable: true,
        transient: coverages.transient,
      },
    }));
  }
  const byId = new Map<
    string,
    { payerName: string | null; planType: string | null; eligibility: PaQueueCase["eligibility"] }
  >();
  for (const row of coverages.data) {
    const coverage = mapCoverageFact(row, organizationId);
    if (!coverage) {
      continue;
    }
    byId.set(coverage.id, coverage);
  }
  return cases.map((item) => {
    const coverage = item.coverageId ? byId.get(item.coverageId) : undefined;
    if (!coverage) {
      return {
        ...item,
        eligibility: UNAVAILABLE_ELIGIBILITY,
        eligibilityRead: { attempts: coverages.attempts, unavailable: true, transient: false },
      };
    }
    return {
      ...item,
      payerName: item.payerName ?? coverage.payerName,
      planType: coverage.planType,
      eligibility: coverage.eligibility,
      eligibilityRead: { attempts: coverages.attempts, unavailable: false, transient: false },
    };
  });
}

function mapCoverageFact(value: unknown, organizationId: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (record.organization_id !== organizationId || typeof record.id !== "string") {
    return null;
  }
  const eligibility = coverageEligibility(record.eligibility_status, record.id);
  if (!eligibility) {
    return null;
  }
  return {
    id: record.id,
    payerName: typeof record.payer_name === "string" ? record.payer_name : null,
    planType: typeof record.plan_type === "string" ? record.plan_type : null,
    eligibility,
  };
}

function coverageEligibility(
  status: unknown,
  coverageReference: string,
): PaQueueCase["eligibility"] | null {
  if (status === "active" || status === "inactive") {
    return { state: "verified", status, coverageReference };
  }
  if (status === "pending" || status === "unable_to_verify") {
    return { state: "unverified", status, coverageReference };
  }
  return null;
}

function textField(value: unknown, key: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return "";
  }
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field : "";
}

function uniqueIds(rows: unknown[], key: string) {
  const ids = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      continue;
    }
    const value = (row as Record<string, unknown>)[key];
    if (typeof value === "string" && value.length > 0) {
      ids.add(value);
    }
  }
  return [...ids];
}
