import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const DATABASE = "supabase_db_workspace";
const FP_A = "a".repeat(64);
const FP_B = "b".repeat(64);
const FUNCTION_ARGS =
  "public.record_payer_idempotency_attempt(uuid,text,text,text,text,text,integer,uuid,text)";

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

function psql(sql) {
  return execFileSync(
    "docker",
    ["exec", "-i", DATABASE, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A"],
    { input: sql, encoding: "utf8" },
  );
}

function psqlAsync(sql) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      ["exec", "-i", DATABASE, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A"],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr || stdout || `psql exited ${code}`));
        return;
      }
      resolve(stdout);
    });
    child.stdin.end(sql);
  });
}

function proofRows(output) {
  return new Map(
    output
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const separator = line.indexOf("|");
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );
}

const ready = localDatabaseReady();
if (process.env.SHIFTMESH_REQUIRE_LOCAL_DB === "1" && !ready) {
  throw new Error("Disposable local database is not running");
}

test(
  "payer idempotency enforces organization isolation, replay, and rollback",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const rows = proofRows(psql(isolationSql()));
    const expected = {
      "anon-execute": "false",
      "anon-table": "false",
      "service-execute": "false",
      "service-table": "false",
      "auth-execute": "true",
      "sensitive-columns": "0",
      "secret-audit": "0",
      "invalid-key": "rejected",
      "transient-1": "retry_scheduled|1",
      "transient-backoff": "scheduled",
      "transient-2": "retry_scheduled|2",
      "transient-3": "retry_exhausted|3",
      "transient-4": "retry_exhausted|3",
      "transient-open": "retry_exhausted",
      "transient-retry": "null",
      "permanent-1": "failed|1",
      "permanent-2": "failed|1",
      "permanent-open": "1",
      "missing-open": "1",
      "missing-after": "accepted|completed",
      "missing-resolved": "0",
      "replay": "replay|completed",
      "replay-count": "1",
      "conflict": "conflict|quarantined",
      "conflict-again": "conflict|quarantined",
      "conflict-open": "1",
      "conflict-fingerprint": FP_A,
      "order-high": "accepted|completed",
      "order-low": "out_of_order|quarantined",
      "order-replay": "replay|quarantined",
      "order-open": "1",
      "live-call": "false",
      "admin-live-call": "denied",
      "owner-audit-update": "denied",
      "owner-audit-delete": "denied",
      "admin-audit-delete": "denied",
      "other-visible": "0",
      "direct-forged": "denied",
      "forged": "denied",
      "forged-rows": "0",
      "scheduler": "denied",
      "missing-org": "denied",
      "missing-jwt": "denied",
      "anon-call": "denied",
      "rollback-after": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(rows.get(label), detail, label);
    }
    assert.notEqual(rows.get("worker-execute"), "true");
    assert.notEqual(rows.get("worker-table"), "true");
  },
);

test(
  "repeated and concurrent payer attempts share one durable ledger row",
  { skip: ready ? false : "local Supabase database is not running" },
  async () => {
    const org = randomUUID();
    const admin = randomUUID();
    const raceKey = `REQ${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    const replayKey = `REQ${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    const highKey = `RSP${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    const lowKey = `RSP${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    const anchor = randomUUID();
    await psqlAsync(committedFixtureSql(org, admin));
    try {
      const accepted = (await psqlAsync(attemptSql(org, admin, replayKey, "request", FP_A, null, null, null))).trim();
      const replay = (await psqlAsync(attemptSql(org, admin, replayKey, "request", FP_A, null, null, null))).trim();
      const conflict = (await psqlAsync(attemptSql(org, admin, replayKey, "request", FP_B, null, null, null))).trim();
      const high = (await psqlAsync(attemptSql(org, admin, highKey, "response", FP_A, 2, anchor, null))).trim();
      const low = (await psqlAsync(attemptSql(org, admin, lowKey, "response", FP_A, 1, anchor, null))).trim();
      const [firstRace, secondRace] = await Promise.all([
        psqlAsync(attemptSql(org, admin, raceKey, "request", FP_A, null, null, null)),
        psqlAsync(attemptSql(org, admin, raceKey, "request", FP_A, null, null, null)),
      ]);
      const counts = proofRows(
        await psqlAsync(`
          select 'replay-rows|' || count(*)::text
          from public.payer_idempotency_ledger
          where organization_id = '${org}' and idempotency_key = '${replayKey}'
          union all
          select 'race-rows|' || count(*)::text
          from public.payer_idempotency_ledger
          where organization_id = '${org}' and idempotency_key = '${raceKey}'
          union all
          select 'live-calls|' || count(*)::text
          from public.payer_idempotency_ledger
          where organization_id = '${org}' and payer_call_made;
        `),
      );
      assert.equal(accepted, "accepted|completed|1");
      assert.equal(replay, "replay|completed|1");
      assert.equal(conflict, "conflict|quarantined|1");
      assert.equal(high, "accepted|completed|1");
      assert.equal(low, "out_of_order|quarantined|1");
      assert.deepEqual([firstRace.trim(), secondRace.trim()].sort(), [
        "accepted|completed|1",
        "replay|completed|1",
      ]);
      assert.equal(counts.get("replay-rows"), "1");
      assert.equal(counts.get("race-rows"), "1");
      assert.equal(counts.get("live-calls"), "0");
    } finally {
      await psqlAsync(cleanupSql(org, admin));
    }
  },
);

function committedFixtureSql(org, admin) {
  return `
begin;
insert into auth.users (id, email, raw_user_meta_data)
values ('${admin}', 'idem-race-${admin}@example.test', '{"display_name":"Fictional Idempotency Admin"}'::jsonb);
insert into public.organizations (id, name, display_name)
values ('${org}', 'idem-race-${org.slice(0, 8)}', 'Idempotency Race');
insert into public.organization_members (organization_id, profile_id, role, status)
values ('${org}', '${admin}', 'administrator', 'active');
commit;
`;
}

function cleanupSql(org, admin) {
  return `
delete from public.payer_operation_exceptions where organization_id = '${org}';
alter table public.payer_operation_audit disable trigger payer_operation_audit_append_only;
delete from public.payer_operation_audit where organization_id = '${org}';
alter table public.payer_operation_audit enable trigger payer_operation_audit_append_only;
delete from public.payer_idempotency_ledger where organization_id = '${org}';
delete from public.notification_preferences where organization_id = '${org}';
delete from public.organization_members where organization_id = '${org}';
delete from public.organization_settings where organization_id = '${org}';
delete from public.organization_counters where organization_id = '${org}';
delete from public.organizations where id = '${org}';
delete from public.profiles where id = '${admin}';
delete from auth.users where id = '${admin}';
`;
}

function attemptSql(org, admin, key, kind, fingerprint, sequence, anchor, failure) {
  const sequenceSql = sequence === null ? "null" : String(sequence);
  const anchorSql = anchor === null ? "null" : `'${anchor}'::uuid`;
  const failureSql = failure === null ? "null" : `'${failure}'`;
  return `
begin;
create temp table idem_result (detail text);
grant all on table idem_result to authenticated;
do $attempt$
begin
  perform set_config('request.jwt.claim.sub', '${admin}', true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', '${admin}', 'role', 'authenticated')::text,
    true
  );
  set local role authenticated;
  insert into idem_result (detail)
  select result_outcome || '|' || result_state || '|' || result_attempt_count::text
  from public.record_payer_idempotency_attempt(
    '${org}'::uuid,
    '${kind}',
    '${key}',
    'eligibility_inquiry',
    '${fingerprint}',
    '2026.1',
    ${sequenceSql},
    ${anchorSql},
    ${failureSql}
  );
  reset role;
end;
$attempt$;
commit;
select detail from idem_result;
`;
}

function isolationSql() {
  return `
begin;
create temp table payer_idem_proof (
  label text primary key,
  detail text not null
);
grant all on table payer_idem_proof to authenticated;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_scheduler uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_anchor uuid := gen_random_uuid();
  v_fp text := repeat('a', 64);
  v_fp_b text := repeat('b', 64);
  v_outcome text;
  v_state text;
  v_attempt integer;
  v_category text;
  v_count integer;
  v_text text;
  v_worker boolean;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_admin, 'idem-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Idempotency Admin"}'::jsonb),
    (v_scheduler, 'idem-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Fictional Idempotency Scheduler"}'::jsonb),
    (v_other, 'idem-other-' || v_other || '@example.test', '{"display_name":"Fictional Idempotency Other"}'::jsonb);
  insert into public.organizations (id, name, display_name)
  values
    (v_org_a, 'idem-a-' || left(v_org_a::text, 8), 'Idempotency A'),
    (v_org_b, 'idem-b-' || left(v_org_b::text, 8), 'Idempotency B');
  insert into public.organization_members (organization_id, profile_id, role, status)
  values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active'),
    (v_org_b, v_other, 'vob_pa_specialist', 'active');

  insert into payer_idem_proof values (
    'anon-execute',
    has_function_privilege('anon', '${FUNCTION_ARGS}', 'execute')::text
  );
  insert into payer_idem_proof values (
    'anon-table',
    has_table_privilege('anon', 'public.payer_idempotency_ledger', 'select')::text
  );
  insert into payer_idem_proof values (
    'service-execute',
    has_function_privilege('service_role', '${FUNCTION_ARGS}', 'execute')::text
  );
  insert into payer_idem_proof values (
    'service-table',
    has_table_privilege('service_role', 'public.payer_operation_audit', 'insert')::text
  );
  insert into payer_idem_proof values (
    'auth-execute',
    has_function_privilege('authenticated', '${FUNCTION_ARGS}', 'execute')::text
  );
  select exists (select 1 from pg_roles where rolname = 'eligibility_worker') into v_worker;
  if v_worker then
    insert into payer_idem_proof values (
      'worker-execute',
      has_function_privilege('eligibility_worker', '${FUNCTION_ARGS}', 'execute')::text
    );
    insert into payer_idem_proof values (
      'worker-table',
      has_table_privilege('eligibility_worker', 'public.payer_idempotency_ledger', 'insert')::text
    );
  else
    insert into payer_idem_proof values ('worker-execute', 'absent');
    insert into payer_idem_proof values ('worker-table', 'absent');
  end if;
  select count(*) into v_count
  from information_schema.columns
  where table_schema = 'public'
    and table_name in ('payer_idempotency_ledger', 'payer_operation_audit', 'payer_operation_exceptions')
    and column_name in (
      'payload', 'raw_payload', 'token', 'access_token', 'secret', 'password',
      'narrative', 'clinical_narrative', 'member_id', 'notes', 'email',
      'display_name', 'patient_name', 'denial_explanation', 'authorization_number'
    );
  insert into payer_idem_proof values ('sensitive-columns', v_count::text);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  begin
    perform * from public.record_payer_idempotency_attempt(
      v_org_a, 'request', 'patient name', 'eligibility_inquiry', v_fp, '2026.1', null, null, null
    );
    v_text := 'accepted';
  exception
    when invalid_parameter_value then
      v_text := 'rejected';
  end;
  insert into payer_idem_proof values ('invalid-key', v_text);
  select count(*) into v_count
  from public.payer_operation_audit
  where idempotency_key like '%secret%' or idempotency_key like '%patient%';
  insert into payer_idem_proof values ('secret-audit', v_count::text);

  select result_outcome, result_attempt_count
    into v_outcome, v_attempt
  from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-TRANS01', 'eligibility_inquiry', v_fp, '2026.1', null, null, 'transient'
  );
  insert into payer_idem_proof values ('transient-1', v_outcome || '|' || v_attempt::text);
  select case when next_retry_at > pg_catalog.now() then 'scheduled' else 'missing' end into v_text
  from public.payer_idempotency_ledger
  where organization_id = v_org_a and idempotency_key = 'REQ-TRANS01';
  insert into payer_idem_proof values ('transient-backoff', v_text);
  select result_outcome, result_attempt_count
    into v_outcome, v_attempt
  from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-TRANS01', 'eligibility_inquiry', v_fp, '2026.1', null, null, 'transient'
  );
  insert into payer_idem_proof values ('transient-2', v_outcome || '|' || v_attempt::text);
  select result_outcome, result_attempt_count
    into v_outcome, v_attempt
  from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-TRANS01', 'eligibility_inquiry', v_fp, '2026.1', null, null, 'transient'
  );
  insert into payer_idem_proof values ('transient-3', v_outcome || '|' || v_attempt::text);
  select result_outcome, result_attempt_count
    into v_outcome, v_attempt
  from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-TRANS01', 'eligibility_inquiry', v_fp, '2026.1', null, null, 'transient'
  );
  insert into payer_idem_proof values ('transient-4', v_outcome || '|' || v_attempt::text);
  select category into v_text
  from public.payer_operation_exceptions
  where organization_id = v_org_a and idempotency_key = 'REQ-TRANS01' and resolved_at is null;
  insert into payer_idem_proof values ('transient-open', v_text);
  select coalesce(next_retry_at::text, 'null') into v_text
  from public.payer_idempotency_ledger
  where organization_id = v_org_a and idempotency_key = 'REQ-TRANS01';
  insert into payer_idem_proof values ('transient-retry', v_text);

  select result_outcome, result_attempt_count
    into v_outcome, v_attempt
  from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-PERMA01', 'authorization_submission', v_fp, '2026.1', null, null, 'permanent'
  );
  insert into payer_idem_proof values ('permanent-1', v_outcome || '|' || v_attempt::text);
  select result_outcome, result_attempt_count
    into v_outcome, v_attempt
  from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-PERMA01', 'authorization_submission', v_fp, '2026.1', null, null, 'permanent'
  );
  insert into payer_idem_proof values ('permanent-2', v_outcome || '|' || v_attempt::text);
  select count(*) into v_count
  from public.payer_operation_exceptions
  where organization_id = v_org_a and idempotency_key = 'REQ-PERMA01' and resolved_at is null;
  insert into payer_idem_proof values ('permanent-open', v_count::text);

  perform * from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-MISS0001', 'status_inquiry', v_fp, '2026.1', null, null, 'missing_facts'
  );
  select count(*) into v_count
  from public.payer_operation_exceptions
  where organization_id = v_org_a and idempotency_key = 'REQ-MISS0001' and resolved_at is null;
  insert into payer_idem_proof values ('missing-open', v_count::text);
  select result_outcome, result_state into v_outcome, v_state
  from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-MISS0001', 'status_inquiry', v_fp, '2026.1', null, null, null
  );
  insert into payer_idem_proof values ('missing-after', v_outcome || '|' || v_state);
  select count(*) into v_count
  from public.payer_operation_exceptions
  where organization_id = v_org_a and idempotency_key = 'REQ-MISS0001' and resolved_at is null;
  insert into payer_idem_proof values ('missing-resolved', v_count::text);

  perform * from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-REPLAY01', 'decision_retrieval', v_fp, '2026.1', null, null, null
  );
  select result_outcome, result_state into v_outcome, v_state
  from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-REPLAY01', 'decision_retrieval', v_fp, '2026.1', null, null, null
  );
  insert into payer_idem_proof values ('replay', v_outcome || '|' || v_state);
  select count(*) into v_count
  from public.payer_idempotency_ledger
  where organization_id = v_org_a and idempotency_key = 'REQ-REPLAY01';
  insert into payer_idem_proof values ('replay-count', v_count::text);

  perform * from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-CONFL01', 'eligibility_inquiry', v_fp, '2026.1', null, null, null
  );
  select result_outcome, result_state into v_outcome, v_state
  from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-CONFL01', 'eligibility_inquiry', v_fp_b, '2026.1', null, null, null
  );
  insert into payer_idem_proof values ('conflict', v_outcome || '|' || v_state);
  select result_outcome, result_state into v_outcome, v_state
  from public.record_payer_idempotency_attempt(
    v_org_a, 'request', 'REQ-CONFL01', 'eligibility_inquiry', v_fp_b, '2026.1', null, null, null
  );
  insert into payer_idem_proof values ('conflict-again', v_outcome || '|' || v_state);
  select count(*) into v_count
  from public.payer_operation_exceptions
  where organization_id = v_org_a and idempotency_key = 'REQ-CONFL01' and resolved_at is null;
  insert into payer_idem_proof values ('conflict-open', v_count::text);
  select fingerprint into v_text
  from public.payer_idempotency_ledger
  where organization_id = v_org_a and idempotency_key = 'REQ-CONFL01';
  insert into payer_idem_proof values ('conflict-fingerprint', v_text);

  select result_outcome, result_state into v_outcome, v_state
  from public.record_payer_idempotency_attempt(
    v_org_a, 'response', 'REQ-ORDERH1', 'decision_retrieval', v_fp, '2026.1', 2, v_anchor, null
  );
  insert into payer_idem_proof values ('order-high', v_outcome || '|' || v_state);
  select result_outcome, result_state into v_outcome, v_state
  from public.record_payer_idempotency_attempt(
    v_org_a, 'response', 'REQ-ORDERL1', 'decision_retrieval', v_fp, '2026.1', 1, v_anchor, null
  );
  insert into payer_idem_proof values ('order-low', v_outcome || '|' || v_state);
  select result_outcome, result_state into v_outcome, v_state
  from public.record_payer_idempotency_attempt(
    v_org_a, 'response', 'REQ-ORDERL1', 'decision_retrieval', v_fp, '2026.1', 1, v_anchor, null
  );
  insert into payer_idem_proof values ('order-replay', v_outcome || '|' || v_state);
  select count(*) into v_count
  from public.payer_operation_exceptions
  where organization_id = v_org_a and idempotency_key = 'REQ-ORDERL1' and resolved_at is null;
  insert into payer_idem_proof values ('order-open', v_count::text);
  select payer_call_made::text into v_text
  from public.payer_idempotency_ledger
  where organization_id = v_org_a and idempotency_key = 'REQ-REPLAY01';
  insert into payer_idem_proof values ('live-call', v_text);

  begin
    update public.payer_idempotency_ledger
    set payer_call_made = true
    where organization_id = v_org_a;
    v_text := 'allowed';
  exception
    when check_violation or object_not_in_prerequisite_state then
      v_text := 'denied';
  end;
  insert into payer_idem_proof values ('admin-live-call', v_text);

  begin
    delete from public.payer_operation_audit where organization_id = v_org_a;
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into payer_idem_proof values ('admin-audit-delete', v_text);
  reset role;

  begin
    update public.payer_operation_audit
    set outcome = 'replay'
    where organization_id = v_org_a;
    v_text := 'allowed';
  exception
    when object_not_in_prerequisite_state then
      v_text := 'denied';
  end;
  insert into payer_idem_proof values ('owner-audit-update', v_text);
  begin
    delete from public.payer_operation_audit where organization_id = v_org_a;
    v_text := 'allowed';
  exception
    when object_not_in_prerequisite_state then
      v_text := 'denied';
  end;
  insert into payer_idem_proof values ('owner-audit-delete', v_text);

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.payer_idempotency_ledger;
  insert into payer_idem_proof values ('other-visible', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into public.payer_idempotency_ledger (
      organization_id, entry_kind, idempotency_key, operation, fingerprint, adapter_version, state, payer_call_made
    ) values (
      v_org_b, 'request', 'REQ-FORGED1', 'eligibility_inquiry', v_fp, '2026.1', 'received', false
    );
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into payer_idem_proof values ('direct-forged', v_text);
  begin
    perform * from public.record_payer_idempotency_attempt(
      v_org_b, 'request', 'REQ-FORGED1', 'eligibility_inquiry', v_fp, '2026.1', null, null, null
    );
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into payer_idem_proof values ('forged', v_text);
  reset role;
  select count(*) into v_count
  from public.payer_idempotency_ledger
  where organization_id = v_org_b;
  insert into payer_idem_proof values ('forged-rows', v_count::text);

  perform set_config('request.jwt.claim.sub', v_scheduler::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_scheduler, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform * from public.record_payer_idempotency_attempt(
      v_org_a, 'request', 'REQ-SCHED001', 'eligibility_inquiry', v_fp, '2026.1', null, null, null
    );
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into payer_idem_proof values ('scheduler', v_text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform * from public.record_payer_idempotency_attempt(
      null, 'request', 'REQ-NOORG001', 'eligibility_inquiry', v_fp, '2026.1', null, null, null
    );
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into payer_idem_proof values ('missing-org', v_text);
  reset role;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  set local role authenticated;
  begin
    perform * from public.record_payer_idempotency_attempt(
      v_org_a, 'request', 'REQ-NOJWT001', 'eligibility_inquiry', v_fp, '2026.1', null, null, null
    );
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into payer_idem_proof values ('missing-jwt', v_text);
  reset role;

  set local role anon;
  begin
    perform * from public.record_payer_idempotency_attempt(
      v_org_a, 'request', 'REQ-ANON0001', 'eligibility_inquiry', v_fp, '2026.1', null, null, null
    );
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  reset role;
  insert into payer_idem_proof values ('anon-call', v_text);
end;
$proof$;
select label || '|' || detail from payer_idem_proof;
rollback;
select 'rollback-after|' || count(*)::text
from public.payer_idempotency_ledger
where idempotency_key in (
  'REQ-TRANS01', 'REQ-PERMA01', 'REQ-MISS0001', 'REQ-REPLAY01', 'REQ-CONFL01',
  'REQ-ORDERH1', 'REQ-ORDERL1', 'REQ-FORGED1', 'REQ-SCHED001', 'REQ-NOORG001', 'REQ-ANON0001'
);
`;
}
