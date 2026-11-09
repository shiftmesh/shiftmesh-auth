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
  "the health sweep recovers only expired technical work",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const proof = rows(psql(proofSql()));
    const expected = {
      "first-recovered": "1",
      "second-recovered": "1",
      "limit-running": "1",
      "active-state": "running",
      "active-token": "kept",
      "expired-state": "pending",
      "expired-events": "2",
      "repeat-events": "2",
      "future-retry": "retry_wait",
      "due-retry": "pending",
      exhausted: "retry_exhausted",
      "stale-state": "needs_review",
      "stale-failure": "outdated_eligibility",
      "missing-open": "1",
      "job-count": "stable",
      "flags": "0",
      "other-sweep": "denied",
      "other-events": "0",
      "audit-update": "denied",
      "rollback-state": "running",
      "rollback-events": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(proof.get(label), detail, label);
    }
  },
);

test(
  "two health sweeps do not recover the same expired job twice",
  { skip: ready ? false : "local Supabase database is not running" },
  async () => {
    const org = randomUUID();
    const admin = randomUUID();
    await psqlAsync(fixtureSql(org, admin));
    try {
      const results = (
        await Promise.all([sweepSql(org, admin), sweepSql(org, admin)].map((sql) => psqlAsync(sql)))
      )
        .map((value) => value.trim().split("\n").at(-1))
        .sort();
      assert.deepEqual(results, ["0", "1"]);
      const recovered = (
        await psqlAsync(
          `select count(*)::text from public.workflow_rule_events where organization_id = '${org}' and action = 'health_recovered';`,
        )
      ).trim();
      const jobs = (
        await psqlAsync(`select count(*)::text from public.workflow_jobs where organization_id = '${org}';`)
      ).trim();
      assert.equal(recovered, "1");
      assert.equal(jobs, "1");
    } finally {
      await psqlAsync(cleanupSql(org, admin));
    }
  },
);

function sweepSql(org, admin) {
  return `
begin;
select set_config('request.jwt.claim.sub', '${admin}', false);
select set_config('request.jwt.claims', json_build_object('sub', '${admin}', 'role', 'authenticated')::text, false);
set role authenticated;
select result_recovered from public.sweep_workflow_health('${org}', 25);
commit;
`;
}

function fixtureSql(org, admin) {
  return `
begin;
insert into auth.users (id, email, raw_user_meta_data)
values ('${admin}', 'health-${admin}@example.test', '{"display_name":"Fictional Health Admin"}'::jsonb);
insert into public.organizations (id, name, display_name)
values ('${org}', 'health-${org.slice(0, 8)}', 'Health Race');
insert into public.organization_members (organization_id, profile_id, role, status)
values ('${org}', '${admin}', 'administrator', 'active');
insert into public.workflow_worker_scopes (organization_id, activation_approved) values ('${org}', true);
set role workflow_worker;
select public.worker_enqueue_job('${org}', 'CASESWEEP', 'eligibility_verification');
select public.worker_claim_next_job('${org}');
reset role;
update public.workflow_jobs
set lease_expires_at = now() - interval '1 minute'
where organization_id = '${org}';
commit;
`;
}

function cleanupSql(org, admin) {
  return `
alter table public.workflow_rule_events disable trigger workflow_rule_events_append_only;
delete from public.workflow_rule_events where organization_id = '${org}';
alter table public.workflow_rule_events enable trigger workflow_rule_events_append_only;
alter table public.workflow_exception_events disable trigger workflow_exception_events_append_only;
delete from public.workflow_exception_events where organization_id = '${org}';
alter table public.workflow_exception_events enable trigger workflow_exception_events_append_only;
delete from public.workflow_exceptions where organization_id = '${org}';
alter table public.workflow_corrections disable trigger workflow_corrections_append_only;
delete from public.workflow_corrections where organization_id = '${org}';
alter table public.workflow_corrections enable trigger workflow_corrections_append_only;
alter table public.workflow_job_events disable trigger workflow_job_events_append_only;
delete from public.workflow_job_events where organization_id = '${org}';
alter table public.workflow_job_events enable trigger workflow_job_events_append_only;
delete from public.workflow_jobs where organization_id = '${org}';
delete from public.workflow_worker_scopes where organization_id = '${org}';
delete from public.notification_preferences where organization_id = '${org}';
delete from public.organization_members where organization_id = '${org}';
delete from public.organization_settings where organization_id = '${org}';
delete from public.organization_counters where organization_id = '${org}';
delete from public.organizations where id = '${org}';
delete from public.profiles where id = '${admin}';
delete from auth.users where id = '${admin}';
`;
}

function proofSql() {
  return `
begin;
create temp table health_proof (label text primary key, detail text not null);
grant all on table health_proof to workflow_worker, authenticated;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_first uuid;
  v_second uuid;
  v_token uuid;
  v_job uuid;
  v_count integer;
  v_jobs integer;
  v_text text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'health-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Health Admin"}'::jsonb),
    (v_other, 'health-other-' || v_other || '@example.test', '{"display_name":"Fictional Health Other"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'health-a-' || left(v_org_a::text, 8), 'Health A'),
    (v_org_b, 'health-b-' || left(v_org_b::text, 8), 'Health B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_b, v_other, 'administrator', 'active');
  insert into public.workflow_worker_scopes (organization_id, activation_approved) values (v_org_a, true);

  set role workflow_worker;
  perform public.worker_enqueue_job(v_org_a, 'CASELIM1', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform public.worker_enqueue_job(v_org_a, 'CASELIM2', 'pa_requirement');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  reset role;
  update public.workflow_jobs
  set lease_expires_at = now() - interval '1 minute'
  where organization_id = v_org_a and state = 'running';
  select count(*) into v_jobs from public.workflow_jobs where organization_id = v_org_a;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select result_recovered into v_count from public.sweep_workflow_health(v_org_a, 1);
  reset role;
  insert into health_proof values ('first-recovered', v_count::text);
  select count(*) into v_count from public.workflow_jobs where organization_id = v_org_a and state = 'running';
  insert into health_proof values ('limit-running', v_count::text);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select result_recovered into v_count from public.sweep_workflow_health(v_org_a, 1);
  reset role;
  insert into health_proof values ('second-recovered', v_count::text);
  update public.workflow_jobs
  set state = 'completed', outcome_code = 'eligibility_verified', failure_category = null,
      lease_token = null, lease_expires_at = null
  where organization_id = v_org_a;

  set role workflow_worker;
  select result_job_id into v_first from public.worker_enqueue_job(v_org_a, 'CASELIVE', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  select result_job_id into v_second from public.worker_enqueue_job(v_org_a, 'CASEDEAD', 'pa_requirement');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  reset role;
  update public.workflow_jobs set lease_expires_at = now() - interval '1 minute' where id = v_second;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.sweep_workflow_health(v_org_a, 25);
  perform public.sweep_workflow_health(v_org_a, 25);
  reset role;
  select state into v_text from public.workflow_jobs where id = v_first;
  insert into health_proof values ('active-state', v_text);
  select case when lease_token is null then 'cleared' else 'kept' end into v_text
  from public.workflow_jobs where id = v_first;
  insert into health_proof values ('active-token', v_text);
  select state into v_text from public.workflow_jobs where id = v_second;
  insert into health_proof values ('expired-state', v_text);
  select count(*) into v_count from public.workflow_rule_events
  where workflow_job_id = v_second and action in ('health_detected', 'health_recovered');
  insert into health_proof values ('expired-events', v_count::text);
  insert into health_proof values ('repeat-events', v_count::text);
  update public.workflow_jobs
  set state = 'completed', outcome_code = 'monitored', failure_category = null,
      lease_token = null, lease_expires_at = null, next_attempt_at = null
  where organization_id = v_org_a and state in ('pending', 'retry_wait');

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEWAIT', 'documentation_check');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'retry', 'documentation_ready', 'transient', null);
  reset role;
  update public.workflow_jobs set next_attempt_at = now() + interval '1 hour' where id = v_job;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.sweep_workflow_health(v_org_a, 25);
  reset role;
  select state into v_text from public.workflow_jobs where id = v_job;
  insert into health_proof values ('future-retry', v_text);
  update public.workflow_jobs set next_attempt_at = now() - interval '1 second' where id = v_job;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.sweep_workflow_health(v_org_a, 25);
  reset role;
  select state into v_text from public.workflow_jobs where id = v_job;
  insert into health_proof values ('due-retry', v_text);
  update public.workflow_jobs
  set state = 'completed', outcome_code = 'monitored', failure_category = null,
      lease_token = null, lease_expires_at = null, next_attempt_at = null
  where organization_id = v_org_a and state in ('pending', 'retry_wait');

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEEXH', 'packet_preparation');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'retry', 'packet_prepared', 'transient', null);
  reset role;
  update public.workflow_jobs
  set attempt_count = 3, next_attempt_at = now() - interval '1 second'
  where id = v_job;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.sweep_workflow_health(v_org_a, 25);
  reset role;
  select failure_category into v_text from public.workflow_jobs where id = v_job;
  insert into health_proof values ('exhausted', v_text);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASESTALE', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'retry', 'eligibility_verified', 'transient', null);
  reset role;
  update public.workflow_jobs set next_attempt_at = now() - interval '1 second' where id = v_job;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASESTALE', 'eligibility_corrected', 'outdated', null, false);
  perform public.sweep_workflow_health(v_org_a, 25);
  reset role;
  select state into v_text from public.workflow_jobs where id = v_job;
  insert into health_proof values ('stale-state', v_text);
  select failure_category into v_text from public.workflow_jobs where id = v_job;
  insert into health_proof values ('stale-failure', v_text);
  update public.workflow_jobs
  set state = 'completed', outcome_code = 'monitored', failure_category = null,
      lease_token = null, lease_expires_at = null, next_attempt_at = null
  where organization_id = v_org_a and state in ('pending', 'retry_wait');

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEMISS', 'documentation_check');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'documentation_ready', 'missing_documentation', null);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.sweep_workflow_health(v_org_a, 25);
  reset role;
  select count(*) into v_count from public.workflow_exceptions
  where workflow_job_id = v_job and category = 'missing_documentation' and resolved_at is null;
  insert into health_proof values ('missing-open', v_count::text);
  select case when count(*) = v_jobs + 6 then 'stable' else count(*)::text end into v_text
  from public.workflow_jobs where organization_id = v_org_a;
  insert into health_proof values ('job-count', v_text);
  select count(*) into v_count from public.workflow_jobs
  where organization_id = v_org_a and (authorizes_treatment or submits_to_payer or records_payer_decision);
  insert into health_proof values ('flags', v_count::text);

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.sweep_workflow_health(v_org_a, 25);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  select count(*) into v_count from public.workflow_rule_events;
  reset role;
  insert into health_proof values ('other-sweep', v_text);
  insert into health_proof values ('other-events', v_count::text);

  begin
    update public.workflow_rule_events set detail = 'transient' where organization_id = v_org_a;
    v_text := 'allowed';
  exception when object_not_in_prerequisite_state then
    v_text := 'denied';
  end;
  insert into health_proof values ('audit-update', v_text);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEROLL', 'reauthorization');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  reset role;
  update public.workflow_jobs set lease_expires_at = now() - interval '1 minute' where id = v_job;
  begin
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.sweep_workflow_health(v_org_a, 25);
    raise exception 'force rollback' using errcode = 'P0001';
  exception when raise_exception then
    null;
  end;
  reset role;
  select state into v_text from public.workflow_jobs where id = v_job;
  insert into health_proof values ('rollback-state', v_text);
  select count(*) into v_count from public.workflow_rule_events where workflow_job_id = v_job;
  insert into health_proof values ('rollback-events', v_count::text);
end;
$proof$;
select label || '|' || detail from health_proof order by label;
rollback;
`;
}
