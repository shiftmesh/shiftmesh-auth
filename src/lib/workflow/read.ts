import { getOperatorContext } from "@/lib/auth/membership";
import { readRows } from "@/lib/read-retry";
import { canAdministerSecurity } from "@/lib/security/governance";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type WorkflowHealth = {
  pending: number;
  running: number;
  retrying: number;
  blocked: number;
  completed: number;
  realPayerOperationsEnabled: false;
  workerScheduled: false;
  workerActivated: false;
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
      .select("id, stage, state, failure_category, attempt_count, outcome_code")
      .eq("organization_id", access.operator.organizationId),
  );
  if (rows.error || !Array.isArray(rows.data)) return { status: "unavailable" };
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
  return {
    status: "ok",
    health: {
      ...counts,
      realPayerOperationsEnabled: false,
      workerScheduled: false,
      workerActivated: false,
      outcomes: [...outcomeCounts.entries()].map(([outcomeCode, count]) => ({ outcomeCode, count })),
      attention,
    },
  };
}

function text(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" ? value : "";
}

function number(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) ? value : 0;
}
