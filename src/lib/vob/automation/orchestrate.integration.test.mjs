import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { assertDisposableLocalDatabase } from "./local-db-guard.mjs";
import { runAutomatedEligibility } from "./orchestrate.ts";
import { runAutomatedEligibilityWithRetry } from "./retry.ts";
import { openRuntimeSession } from "./session.ts";

const DATABASE = "supabase_db_workspace";
const LOCAL_HOST = "127.0.0.1";
const LOCAL_PORT = 54322;
assertDisposableLocalDatabase({
  host: LOCAL_HOST,
  port: LOCAL_PORT,
  container: DATABASE,
});
const APPLICATION_NAME = "shiftmesh-eligibility-flow-test";
const MIGRATION = "supabase/migrations/20261103220000_automated_eligibility_worker.sql";
const RUNTIME_A = "eligibility_runtime_flow_a";
const RUNTIME_B = "eligibility_runtime_flow_b";
const ORG_A = "00000000-0000-4000-8000-00000000f101";
const ORG_B = "00000000-0000-4000-8000-00000000f102";
const PATIENT_A = "00000000-0000-4000-8000-00000000f111";
const PATIENT_B = "00000000-0000-4000-8000-00000000f112";
const COVERAGE_A = "00000000-0000-4000-8000-00000000f121";
const COVERAGE_B = "00000000-0000-4000-8000-00000000f122";
const CASE_ACTIVE = "00000000-0000-4000-8000-00000000f201";
const CASE_INACTIVE = "00000000-0000-4000-8000-00000000f202";
const CASE_TIMEOUT = "00000000-0000-4000-8000-00000000f203";
const CASE_INCOMPLETE = "00000000-0000-4000-8000-00000000f204";
const CASE_REVIEW = "00000000-0000-4000-8000-00000000f205";
const CASE_CONFLICT = "00000000-0000-4000-8000-00000000f206";
const CASE_ORG_B = "00000000-0000-4000-8000-00000000f207";
const CASE_RACE = "00000000-0000-4000-8000-00000000f208";
const CASE_RACE_OTHER = "00000000-0000-4000-8000-00000000f209";
const MISSING_CASE = "00000000-0000-4000-8000-00000000f2ff";
const RECEIVED_AT = "2026-11-03T18:00:00.000Z";
const { Client } = pg;

function localDatabaseReady() {
  try {
    const status = execFileSync(
      "docker",
      ["inspect", "-f", "{{.State.Health.Status}}", DATABASE],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    return status === "healthy";
  } catch {
    return false;
  }
}

function adminSql(sql) {
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      DATABASE,
      "psql",
      "-U",
      "supabase_admin",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-t",
      "-A",
    ],
    { input: sql, encoding: "utf8" },
  ).trim();
}

function cleanupLocalFlow() {
  adminSql(`
    do $cleanup$
    begin
      if to_regclass('public.audit_events') is not null then
        alter table public.audit_events disable trigger audit_events_append_only;
        delete from public.audit_events
        where organization_id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid);
        alter table public.audit_events enable trigger audit_events_append_only;
      end if;
    end;
    $cleanup$;

    drop policy if exists vob_cases_select_eligibility_definer on public.vob_cases;
    drop policy if exists vob_cases_update_eligibility_definer on public.vob_cases;
    drop policy if exists vob_checklist_items_select_eligibility_definer on public.vob_checklist_items;
    drop policy if exists vob_checklist_items_update_eligibility_definer on public.vob_checklist_items;
    drop policy if exists audit_events_insert_eligibility_definer on public.audit_events;
    drop function if exists public.apply_automated_eligibility(
      uuid, uuid, text, text, text, timestamptz, text, public.eligibility_status,
      date, date, text, text, text, text
    );
    drop view if exists public.eligibility_automation_exceptions;
    drop table if exists public.eligibility_automation_evidence;
    drop table if exists public.eligibility_automation_attempts;
    drop table if exists app_private.eligibility_worker_scopes;
    drop function if exists app_private.assert_eligibility_runtime_scope();

    delete from public.vob_checklist_items
    where vob_case_id in (
      '${CASE_ACTIVE}'::uuid, '${CASE_INACTIVE}'::uuid, '${CASE_TIMEOUT}'::uuid,
      '${CASE_INCOMPLETE}'::uuid, '${CASE_REVIEW}'::uuid, '${CASE_CONFLICT}'::uuid,
      '${CASE_ORG_B}'::uuid, '${CASE_RACE}'::uuid, '${CASE_RACE_OTHER}'::uuid
    );
    delete from public.vob_cases
    where id in (
      '${CASE_ACTIVE}'::uuid, '${CASE_INACTIVE}'::uuid, '${CASE_TIMEOUT}'::uuid,
      '${CASE_INCOMPLETE}'::uuid, '${CASE_REVIEW}'::uuid, '${CASE_CONFLICT}'::uuid,
      '${CASE_ORG_B}'::uuid, '${CASE_RACE}'::uuid, '${CASE_RACE_OTHER}'::uuid
    );
    delete from public.insurance_coverages
    where id in ('${COVERAGE_A}'::uuid, '${COVERAGE_B}'::uuid);
    delete from public.patients
    where id in ('${PATIENT_A}'::uuid, '${PATIENT_B}'::uuid);
    delete from public.organization_counters
    where organization_id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid);
    delete from public.organization_settings
    where organization_id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid);
    delete from public.organization_members
    where organization_id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid);
    delete from public.organizations
    where id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid);

    do $revoke_members$
    declare
      membership record;
    begin
      for membership in
        select role_name.rolname as role_name, member_name.rolname as member_name
        from pg_auth_members granted
        join pg_roles role_name on role_name.oid = granted.roleid
        join pg_roles member_name on member_name.oid = granted.member
        where role_name.rolname in (
          'eligibility_worker',
          'eligibility_worker_definer',
          '${RUNTIME_A}',
          '${RUNTIME_B}'
        )
      loop
        execute format('revoke %I from %I', membership.role_name, membership.member_name);
      end loop;
    end;
    $revoke_members$;

    do $drop_owned$
    begin
      if exists (select 1 from pg_roles where rolname = 'eligibility_worker') then
        execute 'drop owned by eligibility_worker';
      end if;
      if exists (select 1 from pg_roles where rolname = 'eligibility_worker_definer') then
        execute 'drop owned by eligibility_worker_definer';
      end if;
    end;
    $drop_owned$;

    drop role if exists ${RUNTIME_A};
    drop role if exists ${RUNTIME_B};
    drop role if exists eligibility_worker;
    drop role if exists eligibility_worker_definer;
  `);
}

function installFlow(passwordA, passwordB) {
  adminSql(`
    create role eligibility_worker_definer nologin nobypassrls noinherit;
    create role eligibility_worker nologin nobypassrls noinherit;
    create role ${RUNTIME_A} login nobypassrls noinherit password '${passwordA}';
    create role ${RUNTIME_B} login nobypassrls noinherit password '${passwordB}';
    grant eligibility_worker to ${RUNTIME_A};
    grant eligibility_worker to ${RUNTIME_B};
    grant eligibility_worker_definer to postgres;
  `);
  execFileSync("docker", ["cp", MIGRATION, `${DATABASE}:/tmp/phase3c2-flow.sql`]);
  execFileSync("docker", [
    "exec",
    DATABASE,
    "psql",
    "-U",
    "supabase_admin",
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "-q",
    "-f",
    "/tmp/phase3c2-flow.sql",
  ]);
  adminSql(`
    insert into public.organizations (id, name, display_name)
    values
      ('${ORG_A}', 'phase3c2-flow-a', 'Phase 3C2 Flow A'),
      ('${ORG_B}', 'phase3c2-flow-b', 'Phase 3C2 Flow B');

    insert into public.patients (id, organization_id, patient_code, display_name, program)
    values
      ('${PATIENT_A}', '${ORG_A}', 'SM-9701', 'Fictional Flow Patient A', 'TMS'),
      ('${PATIENT_B}', '${ORG_B}', 'SM-9702', 'Fictional Flow Patient B', 'TMS');

    insert into public.insurance_coverages (
      id, organization_id, patient_id, payer_name, member_id, coverage_rank,
      eligibility_status, effective_on
    ) values
      (
        '${COVERAGE_A}', '${ORG_A}', '${PATIENT_A}', 'Fictional E2E Payer',
        'FICTIONAL-FLOW-A', 1, 'pending', date '2026-01-01'
      ),
      (
        '${COVERAGE_B}', '${ORG_B}', '${PATIENT_B}', 'Fictional E2E Payer',
        'FICTIONAL-FLOW-B', 1, 'pending', date '2026-01-01'
      );

    insert into public.vob_cases (
      id, organization_id, vob_code, patient_id, coverage_id, queue_status,
      current_stage, priority, eligibility_status
    ) values
      ('${CASE_ACTIVE}', '${ORG_A}', 'VOB-9701', '${PATIENT_A}', '${COVERAGE_A}', 'in_progress', 1, 'normal', 'pending'),
      ('${CASE_INACTIVE}', '${ORG_A}', 'VOB-9702', '${PATIENT_A}', '${COVERAGE_A}', 'in_progress', 1, 'normal', 'pending'),
      ('${CASE_TIMEOUT}', '${ORG_A}', 'VOB-9703', '${PATIENT_A}', '${COVERAGE_A}', 'in_progress', 1, 'normal', 'pending'),
      ('${CASE_INCOMPLETE}', '${ORG_A}', 'VOB-9704', '${PATIENT_A}', '${COVERAGE_A}', 'in_progress', 1, 'normal', 'pending'),
      ('${CASE_REVIEW}', '${ORG_A}', 'VOB-9705', '${PATIENT_A}', '${COVERAGE_A}', 'in_progress', 1, 'normal', 'pending'),
      ('${CASE_CONFLICT}', '${ORG_A}', 'VOB-9706', '${PATIENT_A}', '${COVERAGE_A}', 'in_progress', 1, 'normal', 'pending'),
      ('${CASE_ORG_B}', '${ORG_B}', 'VOB-9707', '${PATIENT_B}', '${COVERAGE_B}', 'in_progress', 1, 'normal', 'pending'),
      ('${CASE_RACE}', '${ORG_A}', 'VOB-9708', '${PATIENT_A}', '${COVERAGE_A}', 'in_progress', 1, 'normal', 'pending'),
      ('${CASE_RACE_OTHER}', '${ORG_A}', 'VOB-9709', '${PATIENT_A}', '${COVERAGE_A}', 'in_progress', 1, 'normal', 'pending');

    insert into public.vob_checklist_items (
      organization_id, vob_case_id, item_code, label, status, sort_order
    )
    select organization_id, id, 'eligibility', 'Verify eligibility', 'missing', 1
    from public.vob_cases
    where id in (
      '${CASE_ACTIVE}', '${CASE_INACTIVE}', '${CASE_TIMEOUT}', '${CASE_INCOMPLETE}',
      '${CASE_REVIEW}', '${CASE_CONFLICT}', '${CASE_ORG_B}', '${CASE_RACE}', '${CASE_RACE_OTHER}'
    );

    insert into app_private.eligibility_worker_scopes (runtime_role, organization_id)
    values
      ('${RUNTIME_A}', '${ORG_A}'),
      ('${RUNTIME_B}', '${ORG_B}');
  `);
}

async function connectRuntime(role, password) {
  const client = new Client({
    host: LOCAL_HOST,
    port: LOCAL_PORT,
    user: role,
    password,
    database: "postgres",
    application_name: APPLICATION_NAME,
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  return {
    query(sql, params) {
      const pending = params ? client.query(sql, params) : client.query(sql);
      return pending.then((result) => ({ rows: result.rows }));
    },
    close() {
      return client.end();
    },
  };
}

async function runInquiry(role, password, organizationId, inquiry) {
  const session = await openRuntimeSession({
    runtimeRole: role,
    organizationId,
    connect: () => connectRuntime(role, password),
  });
  try {
    return await runAutomatedEligibility({
      session,
      inquiry,
      receivedAt: RECEIVED_AT,
    });
  } finally {
    assert.equal(session.closed, true);
  }
}

function flowState() {
  return JSON.parse(adminSql(`
    select jsonb_build_object(
      'cases', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'eligibility_status', c.eligibility_status,
          'pa_requirement', c.pa_requirement,
          'queue_status', c.queue_status,
          'completed', c.completed_at is not null,
          'checklist', item.status,
          'coverage_status', coverage.eligibility_status
        ) order by c.id)
        from public.vob_cases c
        join public.vob_checklist_items item
          on item.vob_case_id = c.id and item.item_code = 'eligibility'
        join public.insurance_coverages coverage on coverage.id = c.coverage_id
        where c.id in (
          '${CASE_ACTIVE}', '${CASE_INACTIVE}', '${CASE_TIMEOUT}', '${CASE_INCOMPLETE}',
          '${CASE_REVIEW}', '${CASE_CONFLICT}', '${CASE_ORG_B}', '${CASE_RACE}', '${CASE_RACE_OTHER}'
        )
      ), '[]'::jsonb),
      'attempts', coalesce((
        select jsonb_agg(jsonb_build_object(
          'organization_id', organization_id,
          'vob_case_id', vob_case_id,
          'idempotency_key', idempotency_key,
          'outcome', outcome,
          'eligibility_status', eligibility_status
        ) order by idempotency_key, vob_case_id)
        from public.eligibility_automation_attempts
        where organization_id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid)
      ), '[]'::jsonb),
      'audits', coalesce((
        select jsonb_agg(jsonb_build_object(
          'entity_id', entity_id,
          'actor_profile_id', actor_profile_id,
          'actor_member_id', actor_member_id,
          'metadata', change_metadata
        ) order by entity_id, occurred_at)
        from public.audit_events
        where organization_id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid)
          and change_metadata->>'source' = 'eligibility_automation'
      ), '[]'::jsonb),
      'evidence', coalesce((
        select jsonb_agg(jsonb_build_object(
          'vob_case_id', vob_case_id,
          'payload', payload
        ) order by vob_case_id)
        from public.eligibility_automation_evidence
        where organization_id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid)
      ), '[]'::jsonb),
      'sessions', (
        select count(*)
        from pg_stat_activity
        where application_name = '${APPLICATION_NAME}'
      ),
      'exceptions', coalesce((
        select jsonb_agg(vob_case_id order by vob_case_id)
        from public.eligibility_automation_exceptions
        where organization_id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid)
      ), '[]'::jsonb),
      'prior_authorizations', (
        select count(*)
        from public.prior_authorization_cases
        where patient_id in ('${PATIENT_A}'::uuid, '${PATIENT_B}'::uuid)
      )
    )::text;
  `));
}

function caseRow(state, id) {
  return state.cases.find((row) => row.id === id);
}

function attemptsFor(state, key) {
  return state.attempts.filter((row) => row.idempotency_key === key);
}

function auditsFor(state, caseId) {
  return state.audits.filter((row) => row.entity_id === caseId);
}

const ready = localDatabaseReady();
if (process.env.SHIFTMESH_REQUIRE_LOCAL_DB === "1" && !ready) {
  throw new Error("Disposable local database is not running");
}

test(
  "local runtimes process fictional eligibility through the orchestrator",
  { skip: ready ? false : "local Supabase database is not running" },
  async () => {
    const passwordA = randomBytes(24).toString("base64url");
    const passwordB = randomBytes(24).toString("base64url");
    try {
      cleanupLocalFlow();
      installFlow(passwordA, passwordB);
      const runtimeExecute = adminSql(`
        select has_function_privilege(
          '${RUNTIME_A}',
          'public.apply_automated_eligibility(uuid,uuid,text,text,text,timestamptz,text,public.eligibility_status,date,date,text,text,text,text)',
          'execute'
        )::text;
      `);
      assert.equal(runtimeExecute, "false");

      await assert.rejects(
        () =>
          openRuntimeSession({
            runtimeRole: RUNTIME_B,
            organizationId: ORG_B,
            connect: () => connectRuntime(RUNTIME_A, passwordA),
          }),
        /identity did not match/,
      );

      const active = await runInquiry(RUNTIME_A, passwordA, ORG_A, {
        organizationId: ORG_A,
        vobCaseId: CASE_ACTIVE,
        policyCode: "FICTIONAL-E2E-ACTIVE",
        transactionId: "txn-flow-active",
      });
      const activeReplay = await runInquiry(RUNTIME_A, passwordA, ORG_A, {
        organizationId: ORG_A,
        vobCaseId: CASE_ACTIVE,
        policyCode: "FICTIONAL-E2E-ACTIVE",
        transactionId: "txn-flow-active",
      });
      const inactive = await runInquiry(RUNTIME_A, passwordA, ORG_A, {
        organizationId: ORG_A,
        vobCaseId: CASE_INACTIVE,
        policyCode: "FICTIONAL-E2E-INACTIVE",
        transactionId: "txn-flow-inactive",
      });
      const replay = await runInquiry(RUNTIME_A, passwordA, ORG_A, {
        organizationId: ORG_A,
        vobCaseId: CASE_INACTIVE,
        policyCode: "FICTIONAL-E2E-INACTIVE",
        transactionId: "txn-flow-inactive",
      });
      const conflict = await runInquiry(RUNTIME_A, passwordA, ORG_A, {
        organizationId: ORG_A,
        vobCaseId: CASE_CONFLICT,
        policyCode: "FICTIONAL-E2E-ACTIVE",
        transactionId: "txn-flow-inactive",
      });
      const timeoutDelays = [];
      const timeout = await runAutomatedEligibilityWithRetry({
        openSession: () =>
          openRuntimeSession({
            runtimeRole: RUNTIME_A,
            organizationId: ORG_A,
            connect: () => connectRuntime(RUNTIME_A, passwordA),
          }),
        inquiry: {
          organizationId: ORG_A,
          vobCaseId: CASE_TIMEOUT,
          policyCode: "FICTIONAL-E2E-TIMEOUT",
          transactionId: "txn-flow-timeout",
        },
        receivedAt: RECEIVED_AT,
        sleep: async (delayMs) => {
          timeoutDelays.push(delayMs);
        },
      });
      const incomplete = await runInquiry(RUNTIME_A, passwordA, ORG_A, {
        organizationId: ORG_A,
        vobCaseId: CASE_INCOMPLETE,
        policyCode: "FICTIONAL-E2E-INCOMPLETE",
        transactionId: "txn-flow-incomplete",
      });
      const review = await runInquiry(RUNTIME_A, passwordA, ORG_A, {
        organizationId: ORG_A,
        vobCaseId: CASE_REVIEW,
        policyCode: "FICTIONAL-E2E-PENDING",
        transactionId: "txn-flow-review",
      });
      const cross = await runInquiry(RUNTIME_A, passwordA, ORG_A, {
        organizationId: ORG_B,
        vobCaseId: CASE_ORG_B,
        policyCode: "FICTIONAL-E2E-ACTIVE",
        transactionId: "txn-flow-cross",
      });
      const orgB = await runInquiry(RUNTIME_B, passwordB, ORG_B, {
        organizationId: ORG_B,
        vobCaseId: CASE_ORG_B,
        policyCode: "FICTIONAL-E2E-ACTIVE",
        transactionId: "txn-flow-org-b",
      });
      const race = await Promise.all([
        runInquiry(RUNTIME_A, passwordA, ORG_A, {
          organizationId: ORG_A,
          vobCaseId: CASE_RACE,
          policyCode: "FICTIONAL-E2E-ACTIVE",
          transactionId: "txn-flow-race",
        }),
        runInquiry(RUNTIME_A, passwordA, ORG_A, {
          organizationId: ORG_A,
          vobCaseId: CASE_RACE,
          policyCode: "FICTIONAL-E2E-ACTIVE",
          transactionId: "txn-flow-race",
        }),
      ]);
      const raceConflict = await Promise.all([
        runInquiry(RUNTIME_A, passwordA, ORG_A, {
          organizationId: ORG_A,
          vobCaseId: CASE_RACE_OTHER,
          policyCode: "FICTIONAL-E2E-PENDING",
          transactionId: "txn-flow-race-conflict",
        }),
        runInquiry(RUNTIME_A, passwordA, ORG_A, {
          organizationId: ORG_A,
          vobCaseId: CASE_INCOMPLETE,
          policyCode: "FICTIONAL-E2E-INCOMPLETE",
          transactionId: "txn-flow-race-conflict",
        }),
      ]);
      await assert.rejects(() =>
        runInquiry(RUNTIME_A, passwordA, ORG_A, {
          organizationId: ORG_A,
          vobCaseId: MISSING_CASE,
          policyCode: "FICTIONAL-E2E-ACTIVE",
          transactionId: "txn-flow-missing",
        }),
      );

      assert.equal(active.status, "accepted");
      assert.equal(active.eligibilityStatus, "active");
      assert.equal(active.authorizesBilling, false);
      assert.equal(activeReplay.status, "replay");
      assert.equal(activeReplay.checklist, null);
      assert.equal(inactive.status, "accepted");
      assert.equal(inactive.eligibilityStatus, "inactive");
      assert.equal(inactive.authorizesBilling, false);
      assert.equal(replay.status, "replay");
      assert.equal(replay.checklist, null);
      assert.equal(conflict.status, "conflict");
      assert.equal(conflict.eligibilityStatus, null);
      assert.equal(timeout.status, "human_review");
      assert.equal(timeout.escalated, true);
      assert.equal(timeout.attempts, 3);
      assert.equal(timeout.eligibilityStatus, null);
      assert.equal(timeout.authorizesBilling, false);
      assert.deepEqual(timeoutDelays, [1000, 4000]);
      assert.equal(incomplete.status, "human_review");
      assert.equal(incomplete.eligibilityStatus, null);
      assert.equal(review.status, "human_review");
      assert.match(review.decision?.reason ?? "", /pending/);
      assert.equal(cross.status, "outside_worker_scope");
      assert.equal(cross.decision, null);
      assert.equal(orgB.status, "accepted");
      assert.equal(orgB.eligibilityStatus, "active");
      assert.equal(orgB.authorizesBilling, false);
      assert.deepEqual(race.map((result) => result.status).sort(), ["accepted", "replay"]);
      assert.deepEqual(raceConflict.map((result) => result.status).sort(), ["conflict", "human_review"]);
      assert.equal(race.every((result) => result.authorizesBilling === false), true);

      const state = flowState();
      assert.equal(state.sessions, 0);
      const activeCase = caseRow(state, CASE_ACTIVE);
      const inactiveCase = caseRow(state, CASE_INACTIVE);
      const timeoutCase = caseRow(state, CASE_TIMEOUT);
      const incompleteCase = caseRow(state, CASE_INCOMPLETE);
      const reviewCase = caseRow(state, CASE_REVIEW);
      const conflictCase = caseRow(state, CASE_CONFLICT);
      const orgBCase = caseRow(state, CASE_ORG_B);
      const raceCase = caseRow(state, CASE_RACE);
      const raceOtherCase = caseRow(state, CASE_RACE_OTHER);

      assert.equal(activeCase.eligibility_status, "active");
      assert.equal(activeCase.checklist, "complete");
      assert.equal(activeCase.pa_requirement, "unknown");
      assert.equal(activeCase.queue_status, "in_progress");
      assert.equal(activeCase.completed, false);
      assert.equal(activeCase.coverage_status, "pending");

      assert.equal(inactiveCase.eligibility_status, "inactive");
      assert.notEqual(inactiveCase.eligibility_status, "active");
      assert.equal(inactiveCase.checklist, "complete");
      assert.equal(inactiveCase.pa_requirement, "unknown");
      assert.equal(inactiveCase.queue_status, "in_progress");
      assert.equal(inactiveCase.completed, false);
      assert.equal(inactiveCase.coverage_status, "pending");

      for (const unchanged of [timeoutCase, incompleteCase, reviewCase, conflictCase]) {
        assert.equal(unchanged.eligibility_status, "pending");
        assert.equal(unchanged.checklist, "missing");
        assert.equal(unchanged.pa_requirement, "unknown");
        assert.equal(unchanged.completed, false);
        assert.equal(unchanged.coverage_status, "pending");
      }
      assert.equal(orgBCase.eligibility_status, "active");
      assert.equal(orgBCase.pa_requirement, "unknown");
      assert.equal(orgBCase.completed, false);
      assert.equal(orgBCase.coverage_status, "pending");
      assert.equal(raceCase.eligibility_status, "active");
      assert.equal(raceCase.pa_requirement, "unknown");
      assert.equal(raceCase.queue_status, "in_progress");
      assert.equal(raceCase.completed, false);
      assert.equal(raceOtherCase.eligibility_status, "pending");
      assert.equal(raceOtherCase.checklist, "missing");
      assert.equal(raceOtherCase.completed, false);
      assert.equal(state.prior_authorizations, 0);

      assert.equal(attemptsFor(state, "txn-flow-inactive").length, 1);
      assert.equal(attemptsFor(state, "txn-flow-inactive")[0].vob_case_id, CASE_INACTIVE);
      assert.equal(attemptsFor(state, "txn-flow-inactive")[0].eligibility_status, "inactive");
      assert.equal(attemptsFor(state, "txn-flow-active").length, 1);
      assert.equal(attemptsFor(state, "txn-flow-cross").length, 0);
      assert.equal(attemptsFor(state, "txn-flow-missing").length, 0);
      assert.equal(attemptsFor(state, "txn-flow-race").length, 1);
      assert.equal(attemptsFor(state, "txn-flow-race-conflict").length, 1);
      const timeoutAttempts = state.attempts.filter((row) =>
        row.idempotency_key.startsWith("txn-flow-timeout"),
      );
      assert.equal(timeoutAttempts.length, 4);
      assert.equal(timeoutAttempts.filter((row) => row.outcome === "retryable").length, 3);
      assert.equal(timeoutAttempts.filter((row) => row.outcome === "human_review").length, 1);
      assert.equal(timeoutAttempts.every((row) => row.eligibility_status === null), true);
      assert.equal(attemptsFor(state, "txn-flow-incomplete")[0].outcome, "human_review");
      assert.equal(attemptsFor(state, "txn-flow-review")[0].outcome, "human_review");
      assert.equal(
        state.attempts.filter((row) => row.organization_id === ORG_B).length,
        1,
      );

      const inactiveAudits = auditsFor(state, CASE_INACTIVE);
      assert.equal(inactiveAudits.length, 1);
      assert.equal(inactiveAudits[0].actor_profile_id, null);
      assert.equal(inactiveAudits[0].actor_member_id, null);
      assert.equal(inactiveAudits[0].metadata.eligibility_status, "inactive");
      assert.equal(inactiveAudits[0].metadata.outcome, "accepted");
      assert.equal(JSON.stringify(inactiveAudits[0].metadata).includes("DEMO-ELIG"), false);
      assert.deepEqual(Object.keys(inactiveAudits[0].metadata).sort(), [
        "adapter",
        "eligibility_status",
        "outcome",
        "source",
      ]);
      assert.equal(auditsFor(state, CASE_ACTIVE).length, 1);
      assert.equal(auditsFor(state, CASE_ACTIVE)[0].metadata.eligibility_status, "active");
      assert.equal(auditsFor(state, CASE_TIMEOUT).length, 4);
      assert.equal(
        auditsFor(state, CASE_TIMEOUT).every((row) => row.metadata.eligibility_status === undefined),
        true,
      );
      assert.equal(state.exceptions.includes(CASE_TIMEOUT), true);
      assert.equal(state.exceptions.includes(CASE_REVIEW), true);
      assert.equal(state.exceptions.includes(CASE_INCOMPLETE), true);
      assert.equal(state.exceptions.includes(CASE_ACTIVE), false);
      assert.equal(state.exceptions.includes(CASE_INACTIVE), false);
      assert.equal(state.exceptions.includes(CASE_RACE), false);
      assert.equal(auditsFor(state, CASE_CONFLICT).length, 0);
      assert.equal(auditsFor(state, CASE_ORG_B).length, 1);

      const inactiveEvidence = state.evidence.find((row) => row.vob_case_id === CASE_INACTIVE);
      assert.equal(inactiveEvidence.payload.eligibility_status, "inactive");
      assert.equal(inactiveEvidence.payload.reference_number, "DEMO-ELIG-INACTIVE");
      const evidenceText = JSON.stringify(state.evidence);
      assert.equal(/member|subscriber|password|secret|credential/i.test(evidenceText), false);
      assert.equal(
        state.evidence.filter((row) => row.vob_case_id === CASE_INACTIVE).length,
        1,
      );
    } finally {
      cleanupLocalFlow();
      execFileSync("docker", ["exec", DATABASE, "rm", "-f", "/tmp/phase3c2-flow.sql"]);
      const absent = adminSql(`
        select (
          to_regprocedure('public.apply_automated_eligibility(uuid,uuid,text,text,text,timestamptz,text,public.eligibility_status,date,date,text,text,text,text)') is null
          and to_regclass('public.eligibility_automation_attempts') is null
          and not exists (
            select 1 from pg_roles
            where rolname in (
              'eligibility_worker',
              'eligibility_worker_definer',
              '${RUNTIME_A}',
              '${RUNTIME_B}'
            )
          )
          and not exists (
            select 1 from public.organizations
            where id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid)
          )
          and not exists (
            select 1 from public.vob_cases
            where id in (
              '${CASE_ACTIVE}'::uuid, '${CASE_INACTIVE}'::uuid, '${CASE_TIMEOUT}'::uuid,
              '${CASE_INCOMPLETE}'::uuid, '${CASE_REVIEW}'::uuid, '${CASE_CONFLICT}'::uuid,
              '${CASE_ORG_B}'::uuid, '${CASE_RACE}'::uuid, '${CASE_RACE_OTHER}'::uuid
            )
          )
          and not exists (
            select 1 from public.audit_events
            where organization_id in ('${ORG_A}'::uuid, '${ORG_B}'::uuid)
          )
          and (
            select count(*)
            from pg_stat_activity
            where application_name = '${APPLICATION_NAME}'
          ) = 0
        )::text;
      `);
      assert.equal(absent, "true");
    }
  },
);
