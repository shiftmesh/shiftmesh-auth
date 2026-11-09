const STAFF_CATEGORIES = new Set([
  "missing_eligibility",
  "conflicting_eligibility",
  "outdated_eligibility",
  "unverifiable",
  "missing_documentation",
  "permanent",
  "retry_exhausted",
]);

const RESOLVABLE_CATEGORIES = new Set(["transient", "abandoned_lease"]);

export type MonitoredJob = {
  id: string;
  stage: string;
  state: string;
  failureCategory: string | null;
  attemptCount: number;
  leaseExpiresAt: string | null;
  nextAttemptAt: string | null;
  outcomeCode: string | null;
};

export type MonitorEvent = {
  jobId: string;
  fromState: string | null;
  toState: string;
};

export type WorkflowException = {
  jobId: string;
  stage: string;
  category: string;
  staffAction: boolean;
  resolved: boolean;
};

export type WorkflowMonitor = {
  stalled: number;
  expiredLeases: number;
  transient: number;
  retryExhausted: number;
  needsReview: number;
  recoverableJobIds: readonly string[];
  exceptions: readonly WorkflowException[];
  recoveryEvents: number;
  completed: number;
  syntheticCompletions: number;
  authorizesTreatment: false;
  realPayerOperationsEnabled: false;
};

export function monitorWorkflow(input: {
  now: string;
  jobs: readonly MonitoredJob[];
  events: readonly MonitorEvent[];
  priorExceptions?: readonly WorkflowException[];
}): WorkflowMonitor {
  const now = Date.parse(input.now);
  const recoverable: string[] = [];
  const current: WorkflowException[] = [];
  let stalled = 0;
  let transient = 0;
  let retryExhausted = 0;
  let needsReview = 0;
  let completed = 0;
  const seen = new Set<string>();

  for (const job of input.jobs) {
    const leaseExpired = job.leaseExpiresAt !== null && Date.parse(job.leaseExpiresAt) < now;
    if (job.state === "running" && (job.leaseExpiresAt === null || leaseExpired)) {
      stalled += 1;
      recoverable.push(job.id);
      addException(current, seen, job, "abandoned_lease", false);
    } else if (job.state === "retry_wait") {
      transient += 1;
      addException(current, seen, job, "transient", false);
    } else if (job.state === "failed" && job.failureCategory === "retry_exhausted") {
      retryExhausted += 1;
      addException(current, seen, job, "retry_exhausted", true);
    } else if (job.state === "needs_review" || (job.state === "failed" && job.failureCategory === "permanent")) {
      if (job.state === "needs_review") needsReview += 1;
      const category = job.failureCategory || "unverifiable";
      addException(current, seen, job, category, true);
    } else if (job.state === "completed") {
      completed += 1;
    }
  }

  const exceptions = reconcile(current, input.priorExceptions ?? [], input.jobs);
  const recoveryEvents = input.events.filter(
    (event) => event.fromState === "running" && (event.toState === "pending" || event.toState === "retry_wait"),
  ).length;

  return {
    stalled,
    expiredLeases: stalled,
    transient,
    retryExhausted,
    needsReview,
    recoverableJobIds: recoverable,
    exceptions,
    recoveryEvents,
    completed,
    syntheticCompletions: completed,
    authorizesTreatment: false,
    realPayerOperationsEnabled: false,
  };
}

function addException(
  target: WorkflowException[],
  seen: Set<string>,
  job: MonitoredJob,
  category: string,
  staffAction: boolean,
) {
  const key = `${job.id}:${category}`;
  if (seen.has(key)) return;
  seen.add(key);
  target.push({ jobId: job.id, stage: job.stage, category, staffAction, resolved: false });
}

function reconcile(
  current: readonly WorkflowException[],
  prior: readonly WorkflowException[],
  jobs: readonly MonitoredJob[],
): WorkflowException[] {
  const jobsById = new Map(jobs.map((job) => [job.id, job]));
  const merged = new Map<string, WorkflowException>();
  for (const item of [...prior, ...current]) {
    const key = `${item.jobId}:${item.category}`;
    if (merged.has(key)) continue;
    const job = jobsById.get(item.jobId);
    const resolved = canResolve(item.category, job);
    merged.set(key, { ...item, resolved, staffAction: STAFF_CATEGORIES.has(item.category) });
  }
  return [...merged.values()];
}

function canResolve(category: string, job: MonitoredJob | undefined) {
  if (!RESOLVABLE_CATEGORIES.has(category)) return false;
  if (!job) return false;
  if (category === "abandoned_lease") return job.state !== "running";
  return job.state === "completed" || job.state === "pending";
}
