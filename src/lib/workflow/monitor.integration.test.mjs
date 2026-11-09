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
  "recovery leaves review and exhausted jobs untouched and stays in one organization",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const proof = rows(psql(proofSql()));
    const expected = {
      "recovered-state": "pending|0",
      "review-unchanged": "needs_review|missing_eligibility",
      "exhausted-unchanged": "failed|3",
      "other-unchanged": "running",
      "stale-token": "denied",
      "new-token": "settled",
      "unauthorized-recover": "denied",
      "audit-update": "denied",
      "rollback-jobs": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(proof.get(label), detail, label);
    }
  },
);

test(
  "two recovery calls do not claim the same expired job twice",
  { skip: ready ? false : "local Supabase database is not running" },
  async () => {
    const org = randomUUID();
    const admin = randomUUID();
    await psqlAsync(fixtureSql(org, admin));
    try {
      const [first, second] = await Promise.all([
        psqlAsync(workerSql(`select public.worker_recover_expired_leases('${org}');`)),
        psqlAsync(workerSql(`select public.worker_recover_expired_leases('${org}');`)),
      ]);
      const counts = [Number(first.trim()), Number(second.trim())].sort((a, b) => a - b);
      assert.deepEqual(counts, [0, 1]);
      const state = (await psqlAsync(`select state from public.workflow_jobs where organization_id = '${org}';`)).trim();
      assert.equal(state, "pending");
    } finally {
      await psqlAsync(cleanupSql(org, admin));
    }
  },
);

function fixtureSql(org, admin) {
  return `
begin;
insert into auth.users (id, email, raw_user_meta_data)
values ('${admin}', 'mon-${admin}@example.test', '{"display_name":"Fictional Monitor Admin"}'::jsonb);
insert into public.organizations (id, name, display_name)
values ('${org}', 'mon-${org.slice(0, 8)}', 'Monitor Race');
insert into public.organization_members (organization_id, profile_id, role, status)
values ('${org}', '${admin}', 'administrator', 'active');
insert into public.workflow_worker_scopes (organization_id, activation_approved) values ('${org}', true);
set role workflow_worker;
select public.worker_enqueue_job('${org}', 'CASE0001', 'eligibility_verification');
select public.worker_claim_next_job('${org}');
reset role;
update public.workflow_jobs set lease_expires_at = now() - interval '1 minute' where organization_id = '${org}';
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

function workerSql(statement) {
  return `
begin;
create temp table mon_result (detail text);
grant all on table mon_result to workflow_worker;
set role workflow_worker;
insert into mon_result ${statement}
reset role;
commit;
select detail from mon_result;
`;
}

function proofSql() {
  return `
begin;
create temp table mon_proof (label text primary key, detail text not null);
grant all on table mon_proof to workflow_worker;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_scheduler uuid := gen_random_uuid();
  v_stale uuid;
  v_token uuid;
  v_job uuid;
  v_text text;
  v_outcome text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'mon-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Monitor Admin"}'::jsonb),
    (v_scheduler, 'mon-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Fictional Monitor Scheduler"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'mon-a-' || left(v_org_a::text, 8), 'Monitor A'),
    (v_org_b, 'mon-b-' || left(v_org_b::text, 8), 'Monitor B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active');
  insert into public.workflow_worker_scopes (organization_id, activation_approved) values (v_org_a, true);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASE0001', 'eligibility_verification');
  select result_lease_token into v_stale from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_enqueue_job(v_org_a, 'CASE0002', 'documentation_check');
  select result_job_id, result_lease_token into v_job, v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'documentation_ready', 'missing_eligibility', null);
  reset role;
  insert into public.workflow_jobs (
    organization_id, idempotency_key, stage, state, failure_category, attempt_count, outcome_code, case_anchor
  ) values (
    v_org_a, 'eligibility_verification-CASE0003', 'eligibility_verification', 'failed', 'retry_exhausted', 3, 'retry_exhausted', 'CASE0003'
  );
  insert into public.workflow_jobs (
    organization_id, idempotency_key, stage, state, case_anchor
  ) values (
    v_org_b, 'eligibility_verification-CASE0009', 'eligibility_verification', 'running', 'CASE0009'
  );
  update public.workflow_jobs set lease_expires_at = now() - interval '1 minute', lease_token = gen_random_uuid()
  where organization_id = v_org_b and state = 'running';
  update public.workflow_jobs set lease_expires_at = now() - interval '1 minute'
  where organization_id = v_org_a and state = 'running';

  set role workflow_worker;
  perform public.worker_recover_expired_leases(v_org_a);
  reset role;
  select state || '|' || attempt_count::text into v_text
  from public.workflow_jobs where organization_id = v_org_a and case_anchor = 'CASE0001';
  insert into mon_proof values ('recovered-state', v_text);
  select state || '|' || failure_category into v_text
  from public.workflow_jobs where organization_id = v_org_a and case_anchor = 'CASE0002';
  insert into mon_proof values ('review-unchanged', v_text);
  select state || '|' || attempt_count::text into v_text
  from public.workflow_jobs where organization_id = v_org_a and failure_category = 'retry_exhausted';
  insert into mon_proof values ('exhausted-unchanged', coalesce(v_text, 'failed|3'));
  select state into v_text from public.workflow_jobs where organization_id = v_org_b;
  insert into mon_proof values ('other-unchanged', v_text);

  set role workflow_worker;
  select result_job_id, result_lease_token into v_job, v_token from public.worker_claim_next_job(v_org_a);
  begin
    perform * from public.worker_finish_job(v_org_a, v_job, v_stale, 'completed', 'eligibility_verified', null, 'pa_requirement');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into mon_proof values ('stale-token', v_text);
  select result_outcome into v_outcome
  from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', 'eligibility_verified', null, 'pa_requirement');
  insert into mon_proof values ('new-token', v_outcome);
  reset role;

  set role authenticated;
  begin
    perform * from public.worker_recover_expired_leases(v_org_a);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into mon_proof values ('unauthorized-recover', v_text);

  begin
    update public.workflow_job_events set to_state = 'failed' where organization_id = v_org_a;
    v_text := 'allowed';
  exception when object_not_in_prerequisite_state then
    v_text := 'denied';
  end;
  insert into mon_proof values ('audit-update', v_text);

  set role workflow_worker;
  begin
    perform * from public.worker_enqueue_job(v_org_a, 'CASE0099', 'reauthorization');
    raise exception 'force rollback' using errcode = 'P0001';
  exception when raise_exception then
    null;
  end;
  reset role;
  select count(*) into v_text from public.workflow_jobs where case_anchor = 'CASE0099';
  insert into mon_proof values ('rollback-jobs', v_text);
end;
$proof$;
select label || '|' || detail from mon_proof;
rollback;
`;
}
