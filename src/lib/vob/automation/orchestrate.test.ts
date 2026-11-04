import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  AUTOMATION_ATTEMPT_TOKEN,
  planAutomatedEligibility,
  runAutomatedEligibilityAttempt,
} from "./orchestrate.ts";
import { openRuntimeSession } from "./session.ts";
import type { WorkerConnection, WorkerRows } from "./session.ts";
import { DEMO_POLICY_CODE } from "./simulated-payer.ts";
import type { EligibilityInquiry } from "./types.ts";

const ORG_A = "00000000-0000-4000-8000-0000000000a1";
const ORG_B = "00000000-0000-4000-8000-0000000000b2";
const CASE_A = "00000000-0000-4000-8000-0000000000c3";
const CASE_B = "00000000-0000-4000-8000-0000000000c4";
const RECEIVED_AT = "2026-11-03T18:00:00.000Z";
const RUNTIME_A = "eligibility_runtime_flow_a";

function inquiry(overrides: Partial<EligibilityInquiry> = {}): EligibilityInquiry {
  return {
    organizationId: ORG_A,
    vobCaseId: CASE_A,
    policyCode: DEMO_POLICY_CODE,
    transactionId: "txn-flow-001",
    ...overrides,
  };
}

function plan(overrides: Partial<EligibilityInquiry> = {}, boundOrganizationId = ORG_A) {
  return planAutomatedEligibility({
    inquiry: inquiry(overrides),
    receivedAt: RECEIVED_AT,
    boundOrganizationId,
  });
}

describe("automated eligibility plan", () => {
  it("plans verified active coverage without authorizing billing", () => {
    const result = plan();
    assert.equal(result.status, "ready");
    assert.equal(result.authorizesBilling, false);
    if (result.status !== "ready") {
      return;
    }
    assert.equal(result.apply.outcome, "accepted");
    assert.equal(result.apply.eligibilityStatus, "active");
    assert.equal(result.apply.adapter, "simulated-payer");
    assert.equal(result.apply.idempotencyKey, "txn-flow-001");
    assert.equal(result.decision.eligibility?.eligibilityStatus, "active");
  });

  it("keeps verified inactive coverage inactive", () => {
    const result = plan({ policyCode: "FICTIONAL-E2E-INACTIVE" });
    assert.equal(result.status, "ready");
    assert.equal(result.authorizesBilling, false);
    if (result.status !== "ready") {
      return;
    }
    assert.equal(result.apply.eligibilityStatus, "inactive");
    assert.equal(result.apply.terminationOn, "2026-10-31");
    assert.notEqual(result.apply.eligibilityStatus, "active");
    assert.equal(result.decision.eligibility?.eligibilityStatus, "inactive");
  });

  it("plans a timeout as retryable and leaves eligibility columns empty", () => {
    const result = plan({ policyCode: "FICTIONAL-E2E-TIMEOUT" });
    assert.equal(result.status, "ready");
    if (result.status !== "ready") {
      return;
    }
    assert.equal(result.apply.outcome, "retryable");
    assert.equal(result.apply.eligibilityStatus, null);
    assert.equal(result.apply.effectiveOn, null);
    assert.equal(result.apply.verificationSource, null);
    assert.equal(result.decision.eligibility, null);
  });

  it("plans an incomplete response as human review", () => {
    const result = plan({ policyCode: "FICTIONAL-E2E-INCOMPLETE" });
    assert.equal(result.status, "ready");
    if (result.status !== "ready") {
      return;
    }
    assert.equal(result.apply.outcome, "human_review");
    assert.equal(result.apply.eligibilityStatus, null);
    assert.match(result.decision.reason, /incomplete/);
  });

  it("plans a pending benefit as a human-review exception", () => {
    const result = plan({ policyCode: "FICTIONAL-E2E-PENDING" });
    assert.equal(result.status, "ready");
    if (result.status !== "ready") {
      return;
    }
    assert.equal(result.apply.outcome, "human_review");
    assert.equal(result.apply.eligibilityStatus, null);
    assert.match(result.decision.reason, /pending/);
  });

  it("does not call the payer path for another organization", () => {
    const result = plan({ organizationId: ORG_B, policyCode: "FICTIONAL-E2E-INACTIVE" }, ORG_A);
    assert.equal(result.status, "outside_worker_scope");
    assert.equal(result.authorizesBilling, false);
    assert.equal("decision" in result, false);
  });

  it("refuses an identifier-shaped transaction id before a database call", () => {
    const result = plan({ transactionId: "member@example.test" });
    assert.equal(result.status, "refused");
    if (result.status === "refused") {
      assert.equal(result.reason, "transaction_id");
    }
  });
});

describe("runtime session and worker role", () => {
  it("sets the worker role, calls the function, resets the role, and closes", async () => {
    const fake = fakeDatabase({ outcome: "accepted" });
    const session = await openRuntimeSession({
      runtimeRole: RUNTIME_A,
      organizationId: ORG_A,
      connect: async () => fake.connection,
    });
    const result = await runAutomatedEligibilityAttempt({
      attemptToken: AUTOMATION_ATTEMPT_TOKEN,
      session,
      inquiry: inquiry({ policyCode: "FICTIONAL-E2E-INACTIVE" }),
      receivedAt: RECEIVED_AT,
    });
    assert.equal(result.status, "accepted");
    assert.equal(result.eligibilityStatus, "inactive");
    assert.equal(result.checklist, "complete");
    assert.equal(result.authorizesBilling, false);
    assert.equal(session.closed, true);
    assert.equal(fake.closed, true);
    assert.deepEqual(
      fake.queries.filter((query) => !query.startsWith("select session_user")),
      ["SET ROLE eligibility_worker", "RESET ROLE"],
    );
    const apply = fake.calls.find((call) => call.sql.includes("apply_automated_eligibility"));
    assert.ok(apply);
    assert.equal(apply?.params?.[7], "inactive");
    assert.equal(apply?.params?.[6], "accepted");
    await assert.rejects(() => session.query("select 1"), /closed/);
    await session.close();
  });

  it("returns a transaction conflict and still resets and closes", async () => {
    const fake = fakeDatabase({ code: "23505" });
    const session = await openRuntimeSession({
      runtimeRole: RUNTIME_A,
      organizationId: ORG_A,
      connect: async () => fake.connection,
    });
    const result = await runAutomatedEligibilityAttempt({
      attemptToken: AUTOMATION_ATTEMPT_TOKEN,
      session,
      inquiry: inquiry({ vobCaseId: CASE_B }),
      receivedAt: RECEIVED_AT,
    });
    assert.equal(result.status, "conflict");
    assert.equal(result.eligibilityStatus, null);
    assert.equal(result.checklist, null);
    assert.equal(result.authorizesBilling, false);
    assert.equal(fake.queries.includes("RESET ROLE"), true);
    assert.equal(fake.closed, true);
  });

  it("closes a replay without reporting another case update", async () => {
    const fake = fakeDatabase({ outcome: "replay" });
    const session = await openRuntimeSession({
      runtimeRole: RUNTIME_A,
      organizationId: ORG_A,
      connect: async () => fake.connection,
    });
    const result = await runAutomatedEligibilityAttempt({
      attemptToken: AUTOMATION_ATTEMPT_TOKEN,
      session,
      inquiry: inquiry(),
      receivedAt: RECEIVED_AT,
    });
    assert.equal(result.status, "replay");
    assert.equal(result.checklist, null);
    assert.equal(result.eligibilityStatus, null);
    assert.equal(fake.closed, true);
  });

  it("does not open the worker role for an inquiry outside the runtime organization", async () => {
    const fake = fakeDatabase({ outcome: "accepted" });
    const session = await openRuntimeSession({
      runtimeRole: RUNTIME_A,
      organizationId: ORG_A,
      connect: async () => fake.connection,
    });
    const result = await runAutomatedEligibilityAttempt({
      attemptToken: AUTOMATION_ATTEMPT_TOKEN,
      session,
      inquiry: inquiry({ organizationId: ORG_B }),
      receivedAt: RECEIVED_AT,
    });
    assert.equal(result.status, "outside_worker_scope");
    assert.equal(result.decision, null);
    assert.deepEqual(fake.queries, []);
    assert.equal(fake.closed, true);
  });

  it("closes the connection when the authenticated role is not the runtime", async () => {
    const fake = fakeDatabase({ outcome: "accepted", sessionUser: "postgres" });
    await assert.rejects(
      () =>
        openRuntimeSession({
          runtimeRole: RUNTIME_A,
          organizationId: ORG_A,
          connect: async () => fake.connection,
        }),
      /identity did not match/,
    );
    assert.equal(fake.closed, true);
    assert.equal(fake.queries.includes("SET ROLE eligibility_worker"), false);
  });

  it("resets and closes when the role change is applied and the connection then drops", async () => {
    const fake = fakeDatabase({ setRoleError: true });
    const session = await openRuntimeSession({
      runtimeRole: RUNTIME_A,
      organizationId: ORG_A,
      connect: async () => fake.connection,
    });
    await assert.rejects(
      () =>
        runAutomatedEligibilityAttempt({
      attemptToken: AUTOMATION_ATTEMPT_TOKEN,
          session,
          inquiry: inquiry(),
          receivedAt: RECEIVED_AT,
        }),
      /connection dropped/,
    );
    assert.equal(fake.queries.includes("RESET ROLE"), true);
    assert.equal(fake.closed, true);
    assert.equal(session.closed, true);
  });

  it("closes without leaving the worker role when the database write fails", async () => {
    const fake = fakeDatabase({ code: "P0002" });
    const session = await openRuntimeSession({
      runtimeRole: RUNTIME_A,
      organizationId: ORG_A,
      connect: async () => fake.connection,
    });
    await assert.rejects(
      () =>
        runAutomatedEligibilityAttempt({
      attemptToken: AUTOMATION_ATTEMPT_TOKEN,
          session,
          inquiry: inquiry(),
          receivedAt: RECEIVED_AT,
        }),
      /database write failed/,
    );
    assert.equal(fake.currentUser, RUNTIME_A);
    assert.equal(fake.queries.at(-1), "RESET ROLE");
    assert.equal(fake.closed, true);
    assert.equal(session.closed, true);
  });

  it("destroys a pooled connection instead of releasing it", async () => {
    let released = 0;
    const fake = fakeDatabase({});
    const connection = Object.assign(fake.connection, {
      async release() {
        released += 1;
      },
    });
    await assert.rejects(
      () =>
        openRuntimeSession({
          runtimeRole: RUNTIME_A,
          organizationId: ORG_A,
          connect: async () => connection,
        }),
      /pool/,
    );
    assert.equal(released, 0);
    assert.equal(fake.closed, true);
  });

  it("retries destroy after the first close fails", async () => {
    const fake = fakeDatabase({ outcome: "accepted", closeFailures: 1 });
    const session = await openRuntimeSession({
      runtimeRole: RUNTIME_A,
      organizationId: ORG_A,
      connect: async () => fake.connection,
    });
    await assert.rejects(
      () =>
        runAutomatedEligibilityAttempt({
      attemptToken: AUTOMATION_ATTEMPT_TOKEN,
          session,
          inquiry: inquiry(),
          receivedAt: RECEIVED_AT,
        }),
      /destroy failed/,
    );
    assert.equal(session.closed, true);
    assert.equal(fake.closed, true);
  });

  it("closes the connection when resetting the worker role fails", async () => {
    const fake = fakeDatabase({ outcome: "retryable", resetError: true });
    const session = await openRuntimeSession({
      runtimeRole: RUNTIME_A,
      organizationId: ORG_A,
      connect: async () => fake.connection,
    });
    await assert.rejects(
      () =>
        runAutomatedEligibilityAttempt({
      attemptToken: AUTOMATION_ATTEMPT_TOKEN,
          session,
          inquiry: inquiry({ policyCode: "FICTIONAL-E2E-TIMEOUT" }),
          receivedAt: RECEIVED_AT,
        }),
      /reset failed/,
    );
    assert.equal(fake.closed, true);
    assert.equal(session.closed, true);
  });

  it("rejects an attempt that does not come from the retry entry point", async () => {
    const fake = fakeDatabase({ outcome: "accepted" });
    const session = await openRuntimeSession({
      runtimeRole: RUNTIME_A,
      organizationId: ORG_A,
      connect: async () => fake.connection,
    });
    await assert.rejects(
      () =>
        runAutomatedEligibilityAttempt({
          attemptToken: Symbol("not-the-retry-entry"),
          session,
          inquiry: inquiry(),
          receivedAt: RECEIVED_AT,
        }),
      /runAutomatedEligibilityWithRetry/,
    );
    assert.equal(fake.queries.includes("SET ROLE eligibility_worker"), false);
    assert.equal(session.closed, true);
  });

  it("does not call the staff eligibility RPC", () => {
    const source = readFileSync(new URL("./orchestrate.ts", import.meta.url), "utf8");
    assert.match(source, /SET ROLE eligibility_worker/);
    assert.match(source, /RESET ROLE/);
    assert.match(source, /apply_automated_eligibility/);
    assert.doesNotMatch(source, /save_vob_eligibility/);
    assert.doesNotMatch(source, /auth\.uid/);
    assert.doesNotMatch(source, /service_role/);
    assert.doesNotMatch(source, /pa_requirement/);
    assert.doesNotMatch(source, /insurance_coverages/);
  });
});

function fakeDatabase(options: {
  outcome?: string;
  code?: string;
  sessionUser?: string;
  resetError?: boolean;
  setRoleError?: boolean;
  closeFailures?: number;
}) {
  const queries: string[] = [];
  const calls: Array<{ sql: string; params?: readonly unknown[] }> = [];
  let closed = false;
  let currentUser = options.sessionUser ?? RUNTIME_A;
  let closeFailures = options.closeFailures ?? 0;
  const sessionUser = options.sessionUser ?? RUNTIME_A;
  const connection: WorkerConnection = {
    async query(sql: string, params?: readonly unknown[]): Promise<WorkerRows> {
      if (closed) {
        throw new Error("connection closed");
      }
      const compact = sql.replace(/\s+/g, " ").trim();
      calls.push({ sql: compact, params });
      if (compact.startsWith("select session_user")) {
        return { rows: [{ session_user: sessionUser, current_user: currentUser }] };
      }
      if (compact === "SET ROLE eligibility_worker") {
        queries.push(compact);
        currentUser = "eligibility_worker";
        if (options.setRoleError) {
          throw new Error("connection dropped");
        }
        return { rows: [] };
      }
      if (compact === "RESET ROLE") {
        queries.push(compact);
        if (options.resetError) {
          throw new Error("reset failed");
        }
        currentUser = sessionUser;
        return { rows: [] };
      }
      if (compact.includes("apply_automated_eligibility")) {
        if (options.code) {
          throw Object.assign(new Error("database write failed"), { code: options.code });
        }
        return { rows: [{ outcome: options.outcome }] };
      }
      throw new Error(`unexpected sql: ${compact}`);
    },
    async close() {
      if (closeFailures > 0) {
        closeFailures -= 1;
        throw new Error("destroy failed");
      }
      closed = true;
    },
  };
  return {
    connection,
    queries,
    calls,
    get closed() {
      return closed;
    },
    get currentUser() {
      return currentUser;
    },
  };
}
