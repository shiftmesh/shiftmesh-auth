import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const DATABASE = "supabase_db_workspace";
const ENQUEUE = "public.enqueue_workflow_job(uuid,text,text)";

function localDatabaseReady() {
  try {
    return (
      execFileSync("docker", ["inspect", "-f", "{{.State.Health.Status}}", DATABASE], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() === "healthy"
    );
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
      if (code !== 0) reject(new Error(stderr || stdout || `psql exited ${code}`));
      else resolve(stdout);
    });
    child.stdin.end(sql);
  });
}

function rows(output) {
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
  "workflow jobs stay isolated, leased, and unable to approve or submit",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const proof = rows(psql(proofSql()));
    const expected = {
      "anon-execute": "false",
      "service-execute": "false",
      "auth-insert": "false",
      "sensitive-columns": "0",
      "enqueue-replay": "created|replay|1|1",
      "scheduler": "denied",
      "manager-claim": "denied",
      forged: "denied",
      "forged-rows": "0",
      "other-visible": "0",
      "missing-org": "denied",
      "missing-jwt": "denied",
      "packet-flags": "false|false|false|completed",
      "direct-insert": "denied",
      "audit-update": "denied",
      "transient-1": "retry_wait|1|scheduled",
      "transient-2": "retry_wait|2",
      "transient-3": "failed|3",
      "permanent": "failed|1",
      "permanent-again": "denied",
      review: "needs_review|missing_documentation",
      "recover-count": "1",
      "recover-state": "pending|0",
      "stale-after-recover": "denied",
      "stale-after-reclaim": "denied",
      "token-replay": "settled|replay|1",
      "cross-org-settle": "denied",
      "rollback-jobs": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(proof.get(label), detail, label);
    }
    assert.notEqual(proof.get("worker-execute"), "true");
  },
);

test(
  "two concurrent claims take one workflow lease",
  { skip: ready ? false : "local Supabase database is not running" },
  async () => {
    const org = randomUUID();
    const admin = randomUUID();
    const key = `job${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    await psqlAsync(fixtureSql(org, admin));
    try {
      const jobId = (await psqlAsync(callSql(org, admin, `
        select result_job_id::text from public.enqueue_workflow_job('${org}', '${key}', 'eligibility_verification');
      `))).trim();
      const [first, second] = await Promise.all([
        psqlAsync(callSql(org, admin, `select result_outcome || '|' || coalesce(result_lease_token::text, 'none') from public.claim_workflow_job('${org}', '${jobId}');`)),
        psqlAsync(callSql(org, admin, `select result_outcome || '|' || coalesce(result_lease_token::text, 'none') from public.claim_workflow_job('${org}', '${jobId}');`)),
      ]);
      const running = (await psqlAsync(`
        select count(*)::text || '|' || count(distinct lease_token)::text
        from public.workflow_jobs
        where organization_id = '${org}' and state = 'running';
      `)).trim();
      const results = [first.trim(), second.trim()].sort();
      assert.match(results[0], /^claimed\|[0-9a-f-]{36}$/);
      assert.equal(results[1], "unavailable|none");
      assert.equal(running, "1|1");
    } finally {
      await psqlAsync(cleanupSql(org, admin));
    }
  },
);

function fixtureSql(org, admin) {
  return `
begin;
insert into auth.users (id, email, raw_user_meta_data)
values ('${admin}', 'wf-${admin}@example.test', '{"display_name":"Fictional Workflow Admin"}'::jsonb);
insert into public.organizations (id, name, display_name)
values ('${org}', 'wf-${org.slice(0, 8)}', 'Workflow Race');
insert into public.organization_members (organization_id, profile_id, role, status)
values ('${org}', '${admin}', 'administrator', 'active');
commit;
`;
}

function cleanupSql(org, admin) {
  return `
alter table public.workflow_job_events disable trigger workflow_job_events_append_only;
delete from public.workflow_job_events where organization_id = '${org}';
alter table public.workflow_job_events enable trigger workflow_job_events_append_only;
alter table public.workflow_exception_events disable trigger workflow_exception_events_append_only;
delete from public.workflow_exception_events where organization_id = '${org}';
alter table public.workflow_exception_events enable trigger workflow_exception_events_append_only;
delete from public.workflow_exceptions where organization_id = '${org}';
delete from public.workflow_jobs where organization_id = '${org}';
delete from public.notification_preferences where organization_id = '${org}';
delete from public.organization_members where organization_id = '${org}';
delete from public.organization_settings where organization_id = '${org}';
delete from public.organization_counters where organization_id = '${org}';
delete from public.organizations where id = '${org}';
delete from public.profiles where id = '${admin}';
delete from auth.users where id = '${admin}';
`;
}

function callSql(org, admin, statement) {
  return `
begin;
create temp table wf_result (detail text);
grant all on table wf_result to authenticated;
do $call$
begin
  perform set_config('request.jwt.claim.sub', '${admin}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '${admin}', 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into wf_result ${statement}
  reset role;
end;
$call$;
commit;
select detail from wf_result;
`;
}

function proofSql() {
  return `
begin;
create temp table wf_proof (label text primary key, detail text not null);
grant all on table wf_proof to authenticated;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_manager uuid := gen_random_uuid();
  v_scheduler uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_admin_member uuid;
  v_job uuid;
  v_retry uuid;
  v_permanent uuid;
  v_review uuid;
  v_recover uuid;
  v_outcome text;
  v_state text;
  v_attempt integer;
  v_count integer;
  v_bool boolean;
  v_text text;
  v_auth boolean;
  v_submit boolean;
  v_record boolean;
  v_token uuid;
  v_old_token uuid;
  v_worker boolean;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'wf-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Workflow Admin"}'::jsonb),
    (v_manager, 'wf-manager-' || v_manager || '@example.test', '{"display_name":"Fictional Workflow Manager"}'::jsonb),
    (v_scheduler, 'wf-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Fictional Workflow Scheduler"}'::jsonb),
    (v_other, 'wf-other-' || v_other || '@example.test', '{"display_name":"Fictional Workflow Other"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'wf-a-' || left(v_org_a::text, 8), 'Workflow A'),
    (v_org_b, 'wf-b-' || left(v_org_b::text, 8), 'Workflow B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_manager, 'manager', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active'),
    (v_org_b, v_other, 'administrator', 'active');
  select id into v_admin_member from public.organization_members
  where organization_id = v_org_a and profile_id = v_admin;

  insert into wf_proof values ('anon-execute', has_function_privilege('anon', '${ENQUEUE}', 'execute')::text);
  insert into wf_proof values ('service-execute', has_function_privilege('service_role', '${ENQUEUE}', 'execute')::text);
  insert into wf_proof values ('auth-insert', has_table_privilege('authenticated', 'public.workflow_jobs', 'insert')::text);
  select exists (select 1 from pg_roles where rolname = 'eligibility_worker') into v_worker;
  if v_worker then
    insert into wf_proof values ('worker-execute', has_function_privilege('eligibility_worker', '${ENQUEUE}', 'execute')::text);
  else
    insert into wf_proof values ('worker-execute', 'absent');
  end if;
  select count(*) into v_count from information_schema.columns
  where table_schema = 'public'
    and table_name in ('workflow_jobs', 'workflow_job_events')
    and column_name in ('payload', 'token', 'secret', 'narrative', 'email', 'member_id', 'patient_name', 'notes');
  insert into wf_proof values ('sensitive-columns', v_count::text);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select result_outcome into v_outcome from public.enqueue_workflow_job(v_org_a, 'packet-0001', 'packet_preparation');
  select result_outcome into v_state from public.enqueue_workflow_job(v_org_a, 'packet-0001', 'packet_preparation');
  select count(*) into v_count from public.workflow_jobs where organization_id = v_org_a and idempotency_key = 'packet-0001';
  select count(*) into v_attempt from public.workflow_job_events e
    join public.workflow_jobs j on j.id = e.workflow_job_id
    where j.idempotency_key = 'packet-0001';
  insert into wf_proof values ('enqueue-replay', v_outcome || '|' || v_state || '|' || v_count::text || '|' || v_attempt::text);
  select id into v_job from public.workflow_jobs where idempotency_key = 'packet-0001';
  select result_lease_token into v_token from public.claim_workflow_job(v_org_a, v_job);
  select result_state, authorizes_treatment, submits_to_payer, records_payer_decision
    into v_state, v_auth, v_submit, v_record
  from public.settle_workflow_job(v_org_a, v_job, v_token, 'completed', 'packet_prepared', null);
  insert into wf_proof values ('packet-flags', v_auth::text || '|' || v_submit::text || '|' || v_record::text || '|' || v_state);
  begin
    perform * from public.enqueue_workflow_job(v_org_a, 'rollback01', 'reauthorization');
    raise exception 'force rollback' using errcode = 'P0001';
  exception when raise_exception then
    null;
  end;
  select count(*) into v_count from public.workflow_jobs where idempotency_key = 'rollback01';
  insert into wf_proof values ('rollback-jobs', v_count::text);

  select result_job_id into v_retry from public.enqueue_workflow_job(v_org_a, 'retry-00001', 'eligibility_verification');
  select result_lease_token into v_token from public.claim_workflow_job(v_org_a, v_retry);
  select result_state, result_attempt_count into v_state, v_attempt
  from public.settle_workflow_job(v_org_a, v_retry, v_token, 'retry', 'eligibility_verified', 'transient');
  select next_attempt_at > pg_catalog.now() into v_bool from public.workflow_jobs where id = v_retry;
  insert into wf_proof values ('transient-1', v_state || '|' || v_attempt::text || '|' || case when v_bool then 'scheduled' else 'missing' end);
  reset role;
  update public.workflow_jobs set next_attempt_at = pg_catalog.now() - interval '1 second' where id = v_retry;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select result_lease_token into v_token from public.claim_workflow_job(v_org_a, v_retry);
  select result_state, result_attempt_count into v_state, v_attempt
  from public.settle_workflow_job(v_org_a, v_retry, v_token, 'retry', 'eligibility_verified', 'transient');
  insert into wf_proof values ('transient-2', v_state || '|' || v_attempt::text);
  reset role;
  update public.workflow_jobs set next_attempt_at = pg_catalog.now() - interval '1 second' where id = v_retry;
  set local role authenticated;
  select result_lease_token into v_token from public.claim_workflow_job(v_org_a, v_retry);
  select result_state, result_attempt_count into v_state, v_attempt
  from public.settle_workflow_job(v_org_a, v_retry, v_token, 'retry', 'eligibility_verified', 'transient');
  insert into wf_proof values ('transient-3', v_state || '|' || v_attempt::text);

  select result_job_id into v_permanent from public.enqueue_workflow_job(v_org_a, 'perm-000001', 'pa_requirement');
  select result_lease_token into v_token from public.claim_workflow_job(v_org_a, v_permanent);
  select result_state, result_attempt_count into v_state, v_attempt
  from public.settle_workflow_job(v_org_a, v_permanent, v_token, 'permanent', 'requirement_recorded', 'permanent');
  insert into wf_proof values ('permanent', v_state || '|' || v_attempt::text);
  begin
    perform * from public.settle_workflow_job(v_org_a, v_permanent, v_token, 'retry', 'requirement_recorded', 'transient');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into wf_proof values ('permanent-again', v_text);

  select result_job_id into v_review from public.enqueue_workflow_job(v_org_a, 'docs-000001', 'documentation_check');
  select result_lease_token into v_token from public.claim_workflow_job(v_org_a, v_review);
  select result_state into v_state
  from public.settle_workflow_job(v_org_a, v_review, v_token, 'needs_review', 'documentation_ready', 'missing_documentation');
  select failure_category into v_text from public.workflow_jobs where id = v_review;
  insert into wf_proof values ('review', v_state || '|' || v_text);

  select result_job_id into v_recover from public.enqueue_workflow_job(v_org_a, 'lease-00001', 'authorization_monitoring');
  perform * from public.claim_workflow_job(v_org_a, v_recover);
  reset role;
  update public.workflow_jobs set lease_expires_at = pg_catalog.now() - interval '1 minute' where id = v_recover;
  set local role authenticated;
  select public.recover_expired_workflow_leases(v_org_a) into v_count;
  insert into wf_proof values ('recover-count', v_count::text);
  select state || '|' || attempt_count::text into v_text from public.workflow_jobs where id = v_recover;
  insert into wf_proof values ('recover-state', v_text);
  select result_lease_token into v_old_token from public.claim_workflow_job(v_org_a, v_recover);
  reset role;
  update public.workflow_jobs set lease_expires_at = pg_catalog.now() - interval '1 minute' where id = v_recover;
  set local role authenticated;
  select public.recover_expired_workflow_leases(v_org_a) into v_count;
  begin
    perform * from public.settle_workflow_job(v_org_a, v_recover, v_old_token, 'completed', 'monitored', null);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into wf_proof values ('stale-after-recover', v_text);
  select result_lease_token into v_token from public.claim_workflow_job(v_org_a, v_recover);
  begin
    perform * from public.settle_workflow_job(v_org_a, v_recover, v_old_token, 'completed', 'monitored', null);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into wf_proof values ('stale-after-reclaim', v_text);
  select result_outcome into v_outcome
  from public.settle_workflow_job(v_org_a, v_recover, v_token, 'completed', 'monitored', null);
  select result_outcome into v_state
  from public.settle_workflow_job(v_org_a, v_recover, v_token, 'completed', 'monitored', null);
  select count(*) into v_count from public.workflow_jobs
  where id = v_recover and state = 'completed' and outcome_code = 'monitored';
  insert into wf_proof values ('token-replay', v_outcome || '|' || v_state || '|' || v_count::text);
  begin
    perform * from public.settle_workflow_job(v_org_b, v_recover, v_token, 'completed', 'monitored', null);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into wf_proof values ('cross-org-settle', v_text);

  begin
    insert into public.workflow_jobs (organization_id, idempotency_key, stage, state)
    values (v_org_a, 'direct-0001', 'eligibility_verification', 'completed');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into wf_proof values ('direct-insert', v_text);
  reset role;

  begin
    update public.workflow_job_events set to_state = 'failed' where organization_id = v_org_a;
    v_text := 'allowed';
  exception when object_not_in_prerequisite_state then
    v_text := 'denied';
  end;
  insert into wf_proof values ('audit-update', v_text);

  perform set_config('request.jwt.claim.sub', v_scheduler::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_scheduler, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform * from public.enqueue_workflow_job(v_org_a, 'sched-000001', 'eligibility_verification');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into wf_proof values ('scheduler', v_text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_manager, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform * from public.claim_workflow_job(v_org_a, v_recover);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into wf_proof values ('manager-claim', v_text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform * from public.enqueue_workflow_job(v_org_b, 'forged-0001', 'eligibility_verification');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into wf_proof values ('forged', v_text);
  begin
    perform * from public.enqueue_workflow_job(null, 'noorg-00001', 'eligibility_verification');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into wf_proof values ('missing-org', v_text);
  reset role;
  select count(*) into v_count from public.workflow_jobs where organization_id = v_org_b;
  insert into wf_proof values ('forged-rows', v_count::text);

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.workflow_jobs;
  insert into wf_proof values ('other-visible', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  set local role authenticated;
  begin
    perform * from public.enqueue_workflow_job(v_org_a, 'nojwt-00001', 'eligibility_verification');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into wf_proof values ('missing-jwt', v_text);
  reset role;
end;
$proof$;
select label || '|' || detail from wf_proof;
rollback;
`;
}
