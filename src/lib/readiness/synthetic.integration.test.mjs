import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const DATABASE = "supabase_db_workspace";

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
  "a synthetic case advances without approval and unsafe paths stop",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const proof = rows(psql(chainSql()));
    const expected = {
      "chain-count": "6",
      "chain-flags": "0",
      "chain-replay": "replay",
      "missing-stop": "needs_review|missing_eligibility",
      "missing-next": "0",
      "stale-token": "denied",
      "token-replay": "replay|1",
      scheduler: "denied",
      forged: "denied",
      "forged-rows": "0",
      "other-visible": "0",
      "audit-update": "denied",
      "direct-insert": "denied",
      "rollback-jobs": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(proof.get(label), detail, label);
    }
  },
);

test(
  "two concurrent synthetic claims issue one lease token",
  { skip: ready ? false : "local Supabase database is not running" },
  async () => {
    const org = randomUUID();
    const admin = randomUUID();
    const key = `syn${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    await psqlAsync(fixtureSql(org, admin));
    try {
      const jobId = (
        await psqlAsync(sessionSql(org, admin, `select result_job_id::text from public.enqueue_workflow_job('${org}', '${key}', 'eligibility_verification');`))
      ).trim();
      const [first, second] = await Promise.all([
        psqlAsync(sessionSql(org, admin, `select result_outcome || '|' || coalesce(result_lease_token::text, 'none') from public.claim_workflow_job('${org}', '${jobId}');`)),
        psqlAsync(sessionSql(org, admin, `select result_outcome || '|' || coalesce(result_lease_token::text, 'none') from public.claim_workflow_job('${org}', '${jobId}');`)),
      ]);
      const results = [first.trim(), second.trim()].sort();
      assert.match(results[0], /^claimed\|[0-9a-f-]{36}$/);
      assert.equal(results[1], "unavailable|none");
    } finally {
      await psqlAsync(cleanupSql(org, admin));
    }
  },
);

function fixtureSql(org, admin) {
  return `
begin;
insert into auth.users (id, email, raw_user_meta_data)
values ('${admin}', 'ready-${admin}@example.test', '{"display_name":"Fictional Readiness Admin"}'::jsonb);
insert into public.organizations (id, name, display_name)
values ('${org}', 'ready-${org.slice(0, 8)}', 'Readiness Race');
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

function sessionSql(org, admin, statement) {
  return `
begin;
create temp table ready_result (detail text);
grant all on table ready_result to authenticated;
do $call$
begin
  perform set_config('request.jwt.claim.sub', '${admin}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '${admin}', 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into ready_result ${statement}
  reset role;
end;
$call$;
commit;
select detail from ready_result;
`;
}

function chainSql() {
  return `
begin;
create temp table ready_proof (label text primary key, detail text not null);
grant all on table ready_proof to authenticated;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_scheduler uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_job uuid;
  v_token uuid;
  v_old uuid;
  v_state text;
  v_category text;
  v_outcome text;
  v_count integer;
  v_flags integer;
  v_text text;
  v_stage text;
  v_key text;
  v_code text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'ready-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Readiness Admin"}'::jsonb),
    (v_scheduler, 'ready-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Fictional Readiness Scheduler"}'::jsonb),
    (v_other, 'ready-other-' || v_other || '@example.test', '{"display_name":"Fictional Readiness Other"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'ready-a-' || left(v_org_a::text, 8), 'Readiness A'),
    (v_org_b, 'ready-b-' || left(v_org_b::text, 8), 'Readiness B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active'),
    (v_org_b, v_other, 'administrator', 'active');

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  for v_stage, v_key, v_code in
    select stage, key, code from (values
      ('eligibility_verification', 'syn-elig001', 'eligibility_verified'),
      ('pa_requirement', 'syn-pareq01', 'requirement_recorded'),
      ('documentation_check', 'syn-docs0001', 'documentation_ready'),
      ('packet_preparation', 'syn-packet1', 'packet_prepared'),
      ('authorization_monitoring', 'syn-mon0001', 'monitored'),
      ('reauthorization', 'syn-reauth1', 'reauthorization_prepared')
    ) as steps(stage, key, code)
  loop
    select result_job_id into v_job from public.enqueue_workflow_job(v_org_a, v_key, v_stage);
    select result_lease_token into v_token from public.claim_workflow_job(v_org_a, v_job);
    perform * from public.settle_workflow_job(v_org_a, v_job, v_token, 'completed', v_code, null);
  end loop;
  select count(*) into v_count from public.workflow_jobs
  where organization_id = v_org_a and state = 'completed' and idempotency_key like 'syn-%';
  select count(*) into v_flags from public.workflow_jobs
  where organization_id = v_org_a
    and (authorizes_treatment or submits_to_payer or records_payer_decision);
  select result_outcome into v_outcome from public.enqueue_workflow_job(v_org_a, 'syn-packet1', 'packet_preparation');
  insert into ready_proof values ('chain-count', v_count::text);
  insert into ready_proof values ('chain-flags', v_flags::text);
  insert into ready_proof values ('chain-replay', v_outcome);

  select result_job_id into v_job from public.enqueue_workflow_job(v_org_a, 'syn-missing1', 'eligibility_verification');
  select result_lease_token into v_token from public.claim_workflow_job(v_org_a, v_job);
  select result_state into v_state
  from public.settle_workflow_job(v_org_a, v_job, v_token, 'needs_review', 'eligibility_verified', 'missing_eligibility');
  select failure_category into v_category from public.workflow_jobs where id = v_job;
  insert into ready_proof values ('missing-stop', v_state || '|' || v_category);
  select count(*) into v_count from public.workflow_jobs where idempotency_key = 'syn-missing-next';
  insert into ready_proof values ('missing-next', v_count::text);

  select result_job_id into v_job from public.enqueue_workflow_job(v_org_a, 'syn-fence01', 'documentation_check');
  select result_lease_token into v_old from public.claim_workflow_job(v_org_a, v_job);
  reset role;
  update public.workflow_jobs set lease_expires_at = pg_catalog.now() - interval '1 minute' where id = v_job;
  set local role authenticated;
  perform public.recover_expired_workflow_leases(v_org_a);
  select result_lease_token into v_token from public.claim_workflow_job(v_org_a, v_job);
  begin
    perform * from public.settle_workflow_job(v_org_a, v_job, v_old, 'completed', 'documentation_ready', null);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into ready_proof values ('stale-token', v_text);
  perform * from public.settle_workflow_job(v_org_a, v_job, v_token, 'completed', 'documentation_ready', null);
  select result_outcome into v_outcome
  from public.settle_workflow_job(v_org_a, v_job, v_token, 'completed', 'documentation_ready', null);
  select count(*) into v_count from public.workflow_jobs where id = v_job and state = 'completed';
  insert into ready_proof values ('token-replay', v_outcome || '|' || v_count::text);

  begin
    perform * from public.enqueue_workflow_job(v_org_b, 'syn-forged1', 'eligibility_verification');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into ready_proof values ('forged', v_text);
  reset role;
  select count(*) into v_count from public.workflow_jobs where organization_id = v_org_b;
  insert into ready_proof values ('forged-rows', v_count::text);
  begin
    update public.workflow_job_events set to_state = 'failed' where organization_id = v_org_a;
    v_text := 'allowed';
  exception when object_not_in_prerequisite_state then
    v_text := 'denied';
  end;
  insert into ready_proof values ('audit-update', v_text);

  perform set_config('request.jwt.claim.sub', v_scheduler::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_scheduler, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform * from public.enqueue_workflow_job(v_org_a, 'syn-sched01', 'eligibility_verification');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into ready_proof values ('scheduler', v_text);
  begin
    insert into public.workflow_jobs (organization_id, idempotency_key, stage, state)
    values (v_org_a, 'syn-direct1', 'eligibility_verification', 'completed');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into ready_proof values ('direct-insert', v_text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.workflow_jobs;
  insert into ready_proof values ('other-visible', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform * from public.enqueue_workflow_job(v_org_a, 'syn-rollback', 'reauthorization');
    raise exception 'force rollback' using errcode = 'P0001';
  exception when raise_exception then
    null;
  end;
  select count(*) into v_count from public.workflow_jobs where idempotency_key = 'syn-rollback';
  insert into ready_proof values ('rollback-jobs', v_count::text);
end;
$proof$;
select label || '|' || detail from ready_proof;
rollback;
`;
}
