import { getOperatorContext } from "@/lib/auth/membership";
import { readRows } from "@/lib/read-retry";
import { canAdministerSecurity } from "@/lib/security/governance";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { monitorWorkflow, type WorkflowMonitor } from "@/lib/workflow/monitor";
import {
  countResumePostures,
  RESUME_POSTURES,
  summarizeWorkflowOperations,
  type ResumeCounts,
  type ResumePosture,
} from "@/lib/workflow/resume";

export type WorkflowHealth = {
  pending: number;
  running: number;
  retrying: number;
  blocked: number;
  completed: number;
  realPayerOperationsEnabled: false;
  workerScheduled: false;
  workerActivated: false;
  monitor: WorkflowMonitor;
  persistedOpenExceptions: number;
  resume: ResumeCounts;
  recovery: {
    automated: number;
    blocked: number;
    recovered: number;
    humanRequired: number;
  };
  outcomes: readonly { outcomeCode: string; count: number }[];
  attention: readonly {
    id: string;
    stage: string;
    state: string;
    failureCategory: string;
    attemptCount: number;
  }[];
};

export type WorkflowHealthResult =
  | { status: "unauthenticated" | "restricted" | "unavailable" }
  | { status: "ok"; health: WorkflowHealth };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadWorkflowHealth(): Promise<WorkflowHealthResult> {
  const access = await getOperatorContext();
  if (access.status === "unauthenticated") return { status: "unauthenticated" };
  if (access.status !== "ok" || !canAdministerSecurity(access.operator.role)) {
    return { status: "restricted" };
  }
  const supabase = await createServerSupabaseClient();
  const rows = await readRows(() =>
    supabase
      .from("workflow_jobs")
      .select("id, stage, state, failure_category, attempt_count, outcome_code, lease_expires_at, next_attempt_at")
      .eq("organization_id", access.operator.organizationId),
  );
  const persisted = await readRows(() =>
    supabase
      .from("workflow_exceptions")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", access.operator.organizationId)
      .is("resolved_at", null),
  );
  const postures = await readRows(() =>
    supabase
      .from("workflow_exceptions")
      .select("resume_posture, resolution, evidence_verified_at, category")
      .eq("organization_id", access.operator.organizationId),
  );
  const ruleEvents = await readRows(() =>
    supabase
      .from("workflow_rule_events")
      .select("action")
      .eq("organization_id", access.operator.organizationId),
  );
  const events = await readRows(() =>
    supabase
      .from("workflow_job_events")
      .select("workflow_job_id, from_state, to_state")
      .eq("organization_id", access.operator.organizationId),
  );
  if (
    rows.error ||
    events.error ||
    persisted.error ||
    postures.error ||
    ruleEvents.error ||
    !Array.isArray(rows.data) ||
    !Array.isArray(events.data) ||
    !Array.isArray(postures.data) ||
    !Array.isArray(ruleEvents.data)
  ) {
    return { status: "unavailable" };
  }
  const resumeRows: {
    resumePosture: ResumePosture;
    resolution: string | null;
    evidenceVerified: boolean;
    category: string;
  }[] = [];
  for (const row of postures.data) {
    if (!row || typeof row !== "object") return { status: "unavailable" };
    const record = row as Record<string, unknown>;
    const posture = text(record, "resume_posture");
    if (!(RESUME_POSTURES as readonly string[]).includes(posture)) return { status: "unavailable" };
    const resolution = text(record, "resolution");
    resumeRows.push({
      resumePosture: posture as ResumePosture,
      resolution: resolution || null,
      evidenceVerified: typeof record.evidence_verified_at === "string" && record.evidence_verified_at.length > 0,
      category: text(record, "category"),
    });
  }
  const counts = { pending: 0, running: 0, retrying: 0, blocked: 0, completed: 0 };
  const outcomeCounts = new Map<string, number>();
  const attention: WorkflowHealth["attention"][number][] = [];
  for (const row of rows.data) {
    if (!row || typeof row !== "object") return { status: "unavailable" };
    const record = row as Record<string, unknown>;
    const state = text(record, "state");
    const id = text(record, "id");
    const stage = text(record, "stage");
    if (!UUID.test(id) || !stage) return { status: "unavailable" };
    if (state === "pending") counts.pending += 1;
    else if (state === "running") counts.running += 1;
    else if (state === "retry_wait") counts.retrying += 1;
    else if (state === "completed") {
      counts.completed += 1;
      const outcome = text(record, "outcome_code");
      if (outcome) outcomeCounts.set(outcome, (outcomeCounts.get(outcome) ?? 0) + 1);
    }
    else if (state === "needs_review" || state === "failed") {
      counts.blocked += 1;
      attention.push({
        id,
        stage,
        state,
        failureCategory: text(record, "failure_category"),
        attemptCount: number(record.attempt_count),
      });
    } else {
      return { status: "unavailable" };
    }
  }
  const ruleActions = ruleEventActions(ruleEvents.data);
  if (!ruleActions) return { status: "unavailable" };
  return {
    status: "ok",
    health: {
      ...counts,
      realPayerOperationsEnabled: false,
      workerScheduled: false,
      workerActivated: false,
      outcomes: [...outcomeCounts.entries()].map(([outcomeCode, count]) => ({ outcomeCode, count })),
      attention,
      persistedOpenExceptions: persisted.count ?? 0,
      resume: countResumePostures(resumeRows),
      recovery: summarizeWorkflowOperations({
        exceptions: resumeRows.map((row) => ({
          category: row.category,
          resumePosture: row.resumePosture,
          resolution: row.resolution,
        })),
        events: ruleActions,
      }),
      monitor: monitorWorkflow({
        now: new Date().toISOString(),
        jobs: rows.data.flatMap((row) => {
          if (!row || typeof row !== "object") return [];
          const record = row as Record<string, unknown>;
          const id = text(record, "id");
          const stage = text(record, "stage");
          const state = text(record, "state");
          if (!id || !stage || !state) return [];
          return [
            {
              id,
              stage,
              state,
              failureCategory: text(record, "failure_category") || null,
              attemptCount: number(record.attempt_count),
              leaseExpiresAt: text(record, "lease_expires_at") || null,
              nextAttemptAt: text(record, "next_attempt_at") || null,
              outcomeCode: text(record, "outcome_code") || null,
            },
          ];
        }),
        events: events.data.flatMap((row) => {
          if (!row || typeof row !== "object") return [];
          const record = row as Record<string, unknown>;
          const jobId = text(record, "workflow_job_id");
          const toState = text(record, "to_state");
          if (!jobId || !toState) return [];
          return [{ jobId, fromState: text(record, "from_state") || null, toState }];
        }),
      }),
    },
  };
}

function ruleEventActions(rows: unknown[]) {
  const actions: { action: string }[] = [];
  for (const row of rows) {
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

function number(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) ? value : 0;
}
