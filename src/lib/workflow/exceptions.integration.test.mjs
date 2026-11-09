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
  "workflow exceptions are durable, deduplicated, and fail closed",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const proof = rows(psql(proofSql()));
    const expected = {
      "open-missing": "1",
      "created-events": "1",
      "updated-events": "1",
      "missing-after-complete": "1",
      "transient-resolved": "verified_state",
      reopened: "1",
      "worker-resolve": "denied",
      "forged-resolve": "denied",
      "manager-resolve": "denied",
      "direct-insert": "denied",
      "audit-update": "denied",
      "other-visible": "0",
      "rollback-exceptions": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(proof.get(label), detail, label);
    }
  },
);

test(
  "two concurrent exception syncs keep one open row",
  { skip: ready ? false : "local Supabase database is not running" },
  async () => {
    const org = randomUUID();
    const admin = randomUUID();
    await psqlAsync(fixtureSql(org, admin));
    try {
      await Promise.all([
        psqlAsync(`update public.workflow_jobs set updated_at = now() where organization_id = '${org}';`),
        psqlAsync(`update public.workflow_jobs set updated_at = now() where organization_id = '${org}';`),
      ]);
      const count = (
        await psqlAsync(
          `select count(*)::text from public.workflow_exceptions where organization_id = '${org}' and resolved_at is null;`,
        )
      ).trim();
      assert.equal(count, "1");
    } finally {
      await psqlAsync(cleanupSql(org, admin));
    }
  },
);

function fixtureSql(org, admin) {
  return `
begin;
insert into auth.users (id, email, raw_user_meta_data)
values ('${admin}', 'ex-${admin}@example.test', '{"display_name":"Fictional Exception Admin"}'::jsonb);
insert into public.organizations (id, name, display_name)
values ('${org}', 'ex-${org.slice(0, 8)}', 'Exception Race');
insert into public.organization_members (organization_id, profile_id, role, status)
values ('${org}', '${admin}', 'administrator', 'active');
insert into public.workflow_worker_scopes (organization_id, activation_approved) values ('${org}', true);
set role workflow_worker;
select public.worker_enqueue_job('${org}', 'CASE0001', 'documentation_check');
select public.worker_claim_next_job('${org}');
reset role;
update public.workflow_jobs
set state = 'needs_review', failure_category = 'missing_documentation', lease_token = null, lease_expires_at = null
where organization_id = '${org}';
commit;
`;
}

function cleanupSql(org, admin) {
  return `
alter table public.workflow_exception_events disable trigger workflow_exception_events_append_only;
delete from public.workflow_exception_events where organization_id = '${org}';
alter table public.workflow_exception_events enable trigger workflow_exception_events_append_only;
delete from public.workflow_exceptions where organization_id = '${org}';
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
create temp table ex_proof (label text primary key, detail text not null);
grant all on table ex_proof to workflow_worker, authenticated;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_manager uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_job uuid;
  v_other_job uuid;
  v_token uuid;
  v_exception uuid;
  v_count integer;
  v_text text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'ex-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Exception Admin"}'::jsonb),
    (v_manager, 'ex-manager-' || v_manager || '@example.test', '{"display_name":"Fictional Exception Manager"}'::jsonb),
    (v_other, 'ex-other-' || v_other || '@example.test', '{"display_name":"Fictional Exception Other"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'ex-a-' || left(v_org_a::text, 8), 'Exception A'),
    (v_org_b, 'ex-b-' || left(v_org_b::text, 8), 'Exception B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_manager, 'manager', 'active'),
    (v_org_b, v_other, 'administrator', 'active');
  insert into public.workflow_worker_scopes (organization_id, activation_approved) values (v_org_a, true);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASE0001', 'documentation_check');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'documentation_ready', 'missing_documentation', null);
  reset role;
  update public.workflow_jobs set stage = 'packet_preparation' where id = v_job;
  select count(*) into v_count from public.workflow_exceptions
  where workflow_job_id = v_job and category = 'missing_documentation' and resolved_at is null;
  insert into ex_proof values ('open-missing', v_count::text);
  select count(*) into v_count from public.workflow_exception_events
  where organization_id = v_org_a and action = 'created';
  insert into ex_proof values ('created-events', v_count::text);
  select count(*) into v_count from public.workflow_exception_events
  where organization_id = v_org_a and action = 'updated';
  insert into ex_proof values ('updated-events', v_count::text);

  set role workflow_worker;
  select result_job_id into v_other_job from public.worker_enqueue_job(v_org_a, 'CASE0002', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_other_job, v_token, 'completed', 'eligibility_verified', null, 'pa_requirement');
  reset role;
  update public.workflow_jobs
  set state = 'completed', outcome_code = 'requirement_recorded'
  where organization_id = v_org_a and state = 'pending';
  select count(*) into v_count from public.workflow_exceptions
  where workflow_job_id = v_job and category = 'missing_documentation' and resolved_at is null;
  insert into ex_proof values ('missing-after-complete', v_count::text);

  set role workflow_worker;
  select result_job_id into v_other_job from public.worker_enqueue_job(v_org_a, 'CASE0003', 'pa_requirement');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_other_job, v_token, 'retry', 'requirement_recorded', 'transient', null);
  reset role;
  update public.workflow_jobs set next_attempt_at = now() - interval '1 second' where id = v_other_job;
  set role workflow_worker;
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_other_job, v_token, 'completed', 'requirement_recorded', null, 'documentation_check');
  reset role;
  select resolution into v_text from public.workflow_exceptions
  where workflow_job_id = v_other_job and category = 'transient';
  insert into ex_proof values ('transient-resolved', v_text);

  update public.workflow_jobs
  set state = 'retry_wait', failure_category = 'transient', next_attempt_at = now() + interval '1 second'
  where id = v_other_job;
  select count(*) into v_count from public.workflow_exception_events
  where organization_id = v_org_a and action = 'reopened';
  insert into ex_proof values ('reopened', v_count::text);

  select id into v_exception from public.workflow_exceptions
  where workflow_job_id = v_job and category = 'missing_documentation' and resolved_at is null;
  set role workflow_worker;
  begin
    perform public.resolve_workflow_exception(v_org_a, v_exception);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into ex_proof values ('worker-resolve', v_text);

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.resolve_workflow_exception(v_org_a, v_exception);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into ex_proof values ('forged-resolve', v_text);

  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_manager, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.resolve_workflow_exception(v_org_a, v_exception);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into ex_proof values ('manager-resolve', v_text);

  set local role authenticated;
  begin
    insert into public.workflow_exceptions (organization_id, workflow_job_id, category, stage)
    values (v_org_a, v_job, 'permanent', 'documentation_check');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into ex_proof values ('direct-insert', v_text);

  begin
    update public.workflow_exception_events set action = 'updated' where organization_id = v_org_a;
    v_text := 'allowed';
  exception when object_not_in_prerequisite_state then
    v_text := 'denied';
  end;
  insert into ex_proof values ('audit-update', v_text);

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.workflow_exceptions;
  reset role;
  insert into ex_proof values ('other-visible', v_count::text);

  update public.workflow_jobs
  set state = 'completed', outcome_code = 'monitored'
  where organization_id = v_org_a and state in ('pending', 'retry_wait');
  set role workflow_worker;
  begin
    select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASE0099', 'eligibility_verification');
    select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
    perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'eligibility_verified', 'missing_eligibility', null);
    raise exception 'force rollback' using errcode = 'P0001';
  exception when raise_exception then
    null;
  end;
  reset role;
  select count(*) into v_count from public.workflow_exceptions where workflow_job_id in (
    select id from public.workflow_jobs where case_anchor = 'CASE0099'
  );
  insert into ex_proof values ('rollback-exceptions', v_count::text);
end;
$proof$;
select label || '|' || detail from ex_proof;
rollback;
`;
}
