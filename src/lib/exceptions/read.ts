import { getOperatorContext } from "@/lib/auth/membership";
import {
  buildExceptionBoard,
  type EligibilityReview,
  type ExceptionBoard,
  type PaExceptionCase,
} from "@/lib/exceptions/consolidate";
import type { FactRead } from "@/lib/prior-authorization/model";
import { listOrganizationPriorAuthorizations } from "@/lib/prior-authorization/read";
import { listEligibilityExceptions, listVobExceptionSubjects } from "@/lib/vob/read";
import { readRows } from "@/lib/read-retry";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { WorkflowQueueException } from "@/lib/exceptions/consolidate";

const FAILED: FactRead = { attempts: 0, unavailable: true, transient: false };

const POSTURES = new Set([
  "awaiting_evidence",
  "ready_for_reevaluation",
  "resumed",
  "still_blocked",
  "administratively_closed",
]);

function workflowRows(
  result: { error: boolean; data: unknown },
  organizationId: string,
): WorkflowQueueException[] | null {
  if (result.error || !Array.isArray(result.data)) return null;
  const rows: WorkflowQueueException[] = [];
  for (const row of result.data) {
    if (!row || typeof row !== "object") return null;
    const record = row as Record<string, unknown>;
    const id = text(record, "id");
    const jobId = text(record, "workflow_job_id");
    const stage = text(record, "stage");
    const category = text(record, "category");
    const posture = text(record, "resume_posture");
    const rowOrganizationId = text(record, "organization_id");
    if (
      !id ||
      !jobId ||
      !stage ||
      !category ||
      !POSTURES.has(posture) ||
      rowOrganizationId !== organizationId
    ) {
      return null;
    }
    rows.push({
      id,
      organizationId,
      jobId,
      stage,
      category,
      posture: posture as WorkflowQueueException["posture"],
    });
  }
  return rows;
}

function workflowEventActions(result: { error: boolean; data: unknown }) {
  if (result.error || !Array.isArray(result.data)) return null;
  const actions: { action: string }[] = [];
  for (const row of result.data) {
    if (!row || typeof row !== "object") return null;
    const action = text(row as Record<string, unknown>, "action");
    if (!action) return null;
    actions.push({ action });
  }
  return actions;
}

function text(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" ? value : "";
}

export type ExceptionBoardResult =
  | { status: "ok"; board: ExceptionBoard }
  | { status: "restricted" }
  | { status: "unauthenticated" }
  | { status: "no-membership" };

export async function loadExceptionBoard(evaluatedAt: string): Promise<ExceptionBoardResult> {
  const access = await getOperatorContext();
  if (access.status === "unauthenticated") return { status: "unauthenticated" };
  if (access.status === "no-membership") return { status: "no-membership" };
  if (access.status !== "ok") return { status: "restricted" };
  if (access.operator.role === "scheduler") return { status: "restricted" };

  const supabase = await createServerSupabaseClient();
  const [priorAuthorizations, reviews, subjects, workflowExceptions, workflowEvents] = await Promise.all([
    listOrganizationPriorAuthorizations(),
    listEligibilityExceptions(),
    listVobExceptionSubjects(),
    readRows(() =>
      supabase
        .from("workflow_exceptions")
        .select("id, organization_id, workflow_job_id, stage, category, resume_posture, resolution")
        .eq("organization_id", access.operator.organizationId)
        .or("resolved_at.is.null,and(resolution.eq.authorized,evidence_verified_at.is.null)"),
    ),
    readRows(() =>
      supabase
        .from("workflow_rule_events")
        .select("action")
        .eq("organization_id", access.operator.organizationId),
    ),
  ]);
  if (
    priorAuthorizations.status === "unauthenticated" ||
    reviews.status === "unauthenticated" ||
    subjects.status === "unauthenticated"
  ) {
    return { status: "unauthenticated" };
  }
  if (
    priorAuthorizations.status === "restricted" ||
    reviews.status === "restricted" ||
    subjects.status === "restricted" ||
    priorAuthorizations.status === "no-membership"
  ) {
    return { status: "restricted" };
  }

  const priorAuthorizationRead: FactRead =
    priorAuthorizations.status === "error"
      ? {
          attempts: priorAuthorizations.attempts ?? 1,
          unavailable: true,
          transient: priorAuthorizations.transient === true,
        }
      : { attempts: 1, unavailable: false, transient: false };
  const eligibilityRead: FactRead =
    reviews.status === "error"
      ? { attempts: reviews.attempts, unavailable: true, transient: reviews.transient }
      : FAILED;
  const subjectRead: FactRead =
    subjects.status === "error"
      ? { attempts: subjects.attempts, unavailable: true, transient: subjects.transient }
      : { attempts: 1, unavailable: false, transient: false };

  const dueByCase = new Map<string, string | null>();
  if (subjects.status === "ok") {
    for (const subject of subjects.subjects) dueByCase.set(subject.id, subject.dueOn);
  }

  const eligibilityReviews: EligibilityReview[] | null =
    reviews.status === "ok"
      ? reviews.items.map((item) => ({
          organizationId: access.operator.organizationId,
          vobCaseId: item.vobCaseId,
          vobCode: item.vobCode,
          dueOn: dueByCase.get(item.vobCaseId) ?? null,
          reason: item.reason,
          receivedAt: item.receivedAt,
        }))
      : null;

  const cases: PaExceptionCase[] | null =
    priorAuthorizations.status === "ok"
      ? priorAuthorizations.cases.map((item) => ({
          id: item.id,
          organizationId: item.organizationId,
          caseCode: item.caseCode,
          dueOn: item.dueOn,
          serviceName: item.serviceName,
          procedureCode: item.procedureCode,
          serviceOn: item.serviceOn,
          payerName: item.payerName,
          planType: item.planType,
          documentItems: item.documentItems,
          eligibility: item.eligibility,
          documentRead: item.documentRead,
          eligibilityRead: item.eligibilityRead,
          queueStatus: item.queueStatus,
          decision: item.decision,
          usedUnits: item.usedUnits,
        }))
      : null;

  return {
    status: "ok",
    board: buildExceptionBoard({
      boundOrganizationId: access.operator.organizationId,
      evaluatedAt,
      priorAuthorizations: cases,
      priorAuthorizationRead,
      vobSubjects: subjects.status !== "ok" || subjects.truncated ? null : subjects.subjects,
      vobRead: subjects.status === "error" ? subjectRead : { attempts: 1, unavailable: false, transient: false },
      eligibilityReviews,
      eligibilityRead: reviews.status === "error" ? eligibilityRead : { attempts: 1, unavailable: false, transient: false },
      workflowExceptions: workflowRows(workflowExceptions, access.operator.organizationId),
      workflowEvents: workflowEventActions(workflowEvents),
    }),
  };
}
