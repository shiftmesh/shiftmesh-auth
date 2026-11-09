import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { monitorWorkflow, type MonitoredJob } from "@/lib/workflow/monitor";

const NOW = "2026-11-08T20:00:00.000Z";

function job(overrides: Partial<MonitoredJob> = {}): MonitoredJob {
  return {
    id: "00000000-0000-4000-8000-0000000000a1",
    stage: "eligibility_verification",
    state: "pending",
    failureCategory: null,
    attemptCount: 0,
    leaseExpiresAt: null,
    nextAttemptAt: null,
    outcomeCode: null,
    ...overrides,
  };
}

describe("workflow monitoring", () => {
  it("detects an expired lease as recoverable and leaves review work for staff", () => {
    const report = monitorWorkflow({
      now: NOW,
      jobs: [
        job({ id: "job-stalled", state: "running", leaseExpiresAt: "2026-11-08T19:00:00.000Z" }),
        job({ id: "job-review", state: "needs_review", failureCategory: "missing_eligibility" }),
        job({ id: "job-wait", state: "retry_wait", failureCategory: "transient", attemptCount: 1 }),
        job({ id: "job-exhausted", state: "failed", failureCategory: "retry_exhausted", attemptCount: 3 }),
        job({ id: "job-done", state: "completed", outcomeCode: "eligibility_verified" }),
      ],
      events: [{ jobId: "job-stalled", fromState: "running", toState: "pending" }],
    });
    assert.deepEqual(report.recoverableJobIds, ["job-stalled"]);
    assert.equal(report.stalled, 1);
    assert.equal(report.needsReview, 1);
    assert.equal(report.transient, 1);
    assert.equal(report.retryExhausted, 1);
    assert.equal(report.syntheticCompletions, 1);
    assert.equal(report.recoveryEvents, 1);
    assert.equal(report.authorizesTreatment, false);
    assert.equal(report.realPayerOperationsEnabled, false);
    const review = report.exceptions.find((item) => item.jobId === "job-review");
    assert.equal(review?.resolved, false);
    assert.equal(review?.staffAction, true);
  });

  it("deduplicates exceptions and does not resolve missing evidence", () => {
    const prior = [
      {
        jobId: "job-review",
        stage: "documentation_check",
        category: "missing_documentation",
        staffAction: true,
        resolved: false,
      },
      {
        jobId: "job-review",
        stage: "documentation_check",
        category: "missing_documentation",
        staffAction: true,
        resolved: false,
      },
    ];
    const report = monitorWorkflow({
      now: NOW,
      jobs: [job({ id: "job-review", state: "completed", outcomeCode: "documentation_ready" })],
      events: [],
      priorExceptions: prior,
    });
    const matches = report.exceptions.filter((item) => item.category === "missing_documentation");
    assert.equal(matches.length, 1);
    assert.equal(matches[0]?.resolved, false);
  });

  it("resolves an abandoned lease after the job is no longer running", () => {
    const report = monitorWorkflow({
      now: NOW,
      jobs: [job({ id: "job-stalled", state: "pending" })],
      events: [],
      priorExceptions: [
        {
          jobId: "job-stalled",
          stage: "eligibility_verification",
          category: "abandoned_lease",
          staffAction: false,
          resolved: false,
        },
      ],
    });
    assert.equal(report.exceptions[0]?.resolved, true);
    assert.equal(report.recoverableJobIds.length, 0);
  });
});
