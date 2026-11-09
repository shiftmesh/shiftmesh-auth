import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { executeWorkflowOnce, type ClaimedWorkflowJob, type WorkflowWorkerGateway } from "@/lib/workflow/execute";
import type { WorkflowStage } from "@/lib/workflow/plan";

type Job = {
  id: string;
  stage: WorkflowStage;
  anchor: string;
  state: "pending" | "running" | "completed" | "needs_review";
  token: string | null;
  accepted: string | null;
  outcome: string | null;
  failure: string | null;
};

function memoryGateway(anchor: string) {
  const jobs: Job[] = [
    {
      id: "job-1",
      stage: "eligibility_verification",
      anchor,
      state: "pending",
      token: null,
      accepted: null,
      outcome: null,
      failure: null,
    },
  ];
  let sequence = 1;
  const gateway: WorkflowWorkerGateway = {
    async recoverExpired() {
      return 0;
    },
    async claimNext() {
      const job = jobs.find((item) => item.state === "pending");
      if (!job) return null;
      sequence += 1;
      job.state = "running";
      job.token = `token-${sequence}`;
      return {
        jobId: job.id,
        stage: job.stage,
        caseAnchor: job.anchor,
        leaseToken: job.token,
      } satisfies ClaimedWorkflowJob;
    },
    async finish(input) {
      const job = jobs.find((item) => item.id === input.jobId);
      if (!job || job.token !== input.leaseToken) {
        throw new Error("stale lease");
      }
      job.token = null;
      job.accepted = input.leaseToken;
      job.state = input.disposition === "completed" ? "completed" : "needs_review";
      job.outcome = input.disposition === "completed" ? input.outcomeCode : null;
      job.failure = input.failureCategory;
      let nextJobId: string | null = null;
      if (input.disposition === "completed" && input.nextStage) {
        const existing = jobs.find((item) => item.stage === input.nextStage && item.anchor === job.anchor);
        if (!existing) {
          sequence += 1;
          const created: Job = {
            id: `job-${sequence}`,
            stage: input.nextStage,
            anchor: job.anchor,
            state: "pending",
            token: null,
            accepted: null,
            outcome: null,
            failure: null,
          };
          jobs.push(created);
          nextJobId = created.id;
        } else {
          nextJobId = existing.id;
        }
      }
      return { outcome: "settled" as const, state: job.state, nextJobId };
    },
  };
  return { jobs, gateway };
}

describe("workflow execution", () => {
  it("progresses a complete synthetic case without a second copy of a stage", async () => {
    const { jobs, gateway } = memoryGateway("CASE0001");
    const facts = {
      eligibility: "verified" as const,
      documentation: "ready" as const,
      reauthorizationRecorded: true,
    };
    const seen = [];
    for (let index = 0; index < 8; index += 1) {
      const step = await executeWorkflowOnce({
        organizationId: "00000000-0000-4000-8000-0000000000a1",
        facts,
        gateway,
      });
      seen.push(step.status);
      if (step.status === "idle") break;
      assert.equal(step.authorizesTreatment, false);
      assert.equal(step.submitsToPayer, false);
      assert.equal(step.recordsPayerDecision, false);
      assert.equal(step.realPayerOperationsEnabled, false);
    }
    assert.deepEqual(seen, [
      "completed",
      "completed",
      "completed",
      "completed",
      "completed",
      "completed",
      "idle",
    ]);
    assert.equal(jobs.length, 6);
    assert.equal(new Set(jobs.map((job) => job.stage)).size, 6);
    assert.equal(jobs.every((job) => job.state === "completed"), true);
  });

  it("does not complete a stage when facts are conflicting, outdated, or unverifiable", async () => {
    for (const eligibility of ["conflicting", "outdated", "unverifiable"] as const) {
      const { jobs, gateway } = memoryGateway(`CASE-${eligibility}`);
      const step = await executeWorkflowOnce({
        organizationId: "00000000-0000-4000-8000-0000000000a1",
        facts: { eligibility, documentation: "ready", reauthorizationRecorded: true },
        gateway,
      });
      assert.equal(step.status, "needs_review");
      assert.equal(step.nextStage, null);
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0]?.state, "needs_review");
    }
  });

  it("does not enqueue a later stage when eligibility is missing", async () => {
    const { jobs, gateway } = memoryGateway("CASE0002");
    const step = await executeWorkflowOnce({
      organizationId: "00000000-0000-4000-8000-0000000000a1",
      facts: { eligibility: "missing", documentation: null, reauthorizationRecorded: false },
      gateway,
    });
    assert.equal(step.status, "needs_review");
    assert.equal(step.nextStage, null);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]?.failure, "missing_eligibility");
  });
});
