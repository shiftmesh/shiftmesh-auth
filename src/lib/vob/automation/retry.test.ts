import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runAutomatedEligibilityWithRetry } from "./orchestrate.ts";
import {
  EXHAUSTED_TIMEOUT_REASON,
  PAYER_ATTEMPT_LIMIT,
  attemptTransactionId,
  retryBackoffMs,
} from "./retry.ts";
import { openRuntimeSession } from "./session.ts";
import type { WorkerConnection, WorkerRows } from "./session.ts";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const CASE_ID = "00000000-0000-4000-8000-0000000000c3";
const RUNTIME = "eligibility_runtime_flow_a";
const RECEIVED_AT = "2026-11-03T18:00:00.000Z";

describe("bounded eligibility retry", () => {
  it("stops after three timeouts, waits with backoff, and records staff review", async () => {
    const delays: number[] = [];
    const opened: string[] = [];
    let sessions = 0;
    const result = await runAutomatedEligibilityWithRetry({
      openSession: async () => {
        sessions += 1;
        const session = await openRuntimeSession({
          runtimeRole: RUNTIME,
          organizationId: ORG,
          connect: async () => timeoutConnection(opened),
        });
        return session;
      },
      inquiry: {
        organizationId: ORG,
        vobCaseId: CASE_ID,
        policyCode: "FICTIONAL-E2E-TIMEOUT",
        transactionId: "txn-retry",
      },
      receivedAt: RECEIVED_AT,
      sleep: async (delayMs) => {
        delays.push(delayMs);
      },
    });

    assert.equal(result.escalated, true);
    assert.equal(result.status, "human_review");
    assert.equal(result.attempts, PAYER_ATTEMPT_LIMIT);
    assert.equal(result.authorizesBilling, false);
    assert.equal(result.eligibilityStatus, null);
    assert.deepEqual(delays, [1000, 4000]);
    assert.equal(sessions, 4);
    assert.deepEqual(opened, ["txn-retry.1", "txn-retry.2", "txn-retry.3", "txn-retry.review"]);
    assert.equal(retryBackoffMs(3), null);
    assert.equal(attemptTransactionId("txn-retry", 4), null);
  });

  it("does not retry an accepted response", async () => {
    const delays: number[] = [];
    const result = await runAutomatedEligibilityWithRetry({
      openSession: () =>
        openRuntimeSession({
          runtimeRole: RUNTIME,
          organizationId: ORG,
          connect: async () => fixedConnection("accepted"),
        }),
      inquiry: {
        organizationId: ORG,
        vobCaseId: CASE_ID,
        policyCode: "FICTIONAL-E2E-INACTIVE",
        transactionId: "txn-once",
      },
      receivedAt: RECEIVED_AT,
      sleep: async (delayMs) => {
        delays.push(delayMs);
      },
    });
    assert.equal(result.status, "accepted");
    assert.equal(result.eligibilityStatus, "inactive");
    assert.equal(result.escalated, false);
    assert.equal(result.attempts, 1);
    assert.deepEqual(delays, []);
    assert.equal(EXHAUSTED_TIMEOUT_REASON.includes("3"), true);
  });
});

function timeoutConnection(opened: string[]): WorkerConnection {
  let closed = false;
  let currentUser = RUNTIME;
  return {
    async query(sql: string, params?: readonly unknown[]): Promise<WorkerRows> {
      if (closed) {
        throw new Error("connection closed");
      }
      const compact = sql.replace(/\s+/g, " ").trim();
      if (compact.startsWith("select session_user")) {
        return { rows: [{ session_user: RUNTIME, current_user: currentUser }] };
      }
      if (compact === "SET ROLE eligibility_worker") {
        currentUser = "eligibility_worker";
        return { rows: [] };
      }
      if (compact === "RESET ROLE") {
        currentUser = RUNTIME;
        return { rows: [] };
      }
      if (compact.includes("apply_automated_eligibility")) {
        const transactionId = String(params?.[2] ?? "");
        opened.push(transactionId);
        const outcome = params?.[6] === "human_review" ? "human_review" : "retryable";
        return { rows: [{ outcome }] };
      }
      throw new Error(`unexpected sql: ${compact}`);
    },
    async close() {
      closed = true;
    },
  };
}

function fixedConnection(outcome: string): WorkerConnection {
  let closed = false;
  let currentUser = RUNTIME;
  return {
    async query(sql: string): Promise<WorkerRows> {
      if (closed) {
        throw new Error("connection closed");
      }
      const compact = sql.replace(/\s+/g, " ").trim();
      if (compact.startsWith("select session_user")) {
        return { rows: [{ session_user: RUNTIME, current_user: currentUser }] };
      }
      if (compact === "SET ROLE eligibility_worker") {
        currentUser = "eligibility_worker";
        return { rows: [] };
      }
      if (compact === "RESET ROLE") {
        currentUser = RUNTIME;
        return { rows: [] };
      }
      if (compact.includes("apply_automated_eligibility")) {
        return { rows: [{ outcome }] };
      }
      throw new Error(`unexpected sql: ${compact}`);
    },
    async close() {
      closed = true;
    },
  };
}
