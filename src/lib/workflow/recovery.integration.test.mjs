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
  "automated recovery follows the rule contract and fails closed",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const proof = rows(psql(proofSql()));
    const expected = {
      "transient-state": "pending",
      "automated-once": "1",
      "automated-twice": "1",
      "payer-provenance": "denied",
      "child-state": "needs_review",
      "child-failure": "missing_eligibility",
      reopened: "1",
      "blocked-once": "2",
      "blocked-twice": "2",
      "authorizes-treatment": "false",
      "lease-state": "running",
      "lease-held": "yes",
      "finish-denied": "denied",
      "lease-after-finish": "running",
      "other-visible": "0",
      "manager-record": "denied",
      "direct-event": "denied",
      "audit-update": "denied",
      "rollback-state": "retry_wait",
      "rollback-events": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(proof.get(label), detail, label);
    }
  },
);

test(
  "two concurrent transient recoveries leave one pending job",
  { skip: ready ? false : "local Supabase database is not running" },
  async () => {
    const org = randomUUID();
    const admin = randomUUID();
    await psqlAsync(fixtureSql(org, admin));
    try {
      await Promise.all([recordSql(org, admin), recordSql(org, admin)].map((sql) => psqlAsync(sql)));
      const state = (
        await psqlAsync(`select state from public.workflow_jobs where organization_id = '${org}' and case_anchor = 'CASECONC';`)
      ).trim();
      const automated = (
        await psqlAsync(
          `select count(*)::text from public.workflow_rule_events where organization_id = '${org}' and action = 'automated_recovery';`,
        )
      ).trim();
      assert.equal(state, "pending");
      assert.equal(automated, "1");
    } finally {
      await psqlAsync(cleanupSql(org, admin));
    }
  },
);

function recordSql(org, admin) {
  return `
begin;
select set_config('request.jwt.claim.sub', '${admin}', false);
select set_config('request.jwt.claims', json_build_object('sub', '${admin}', 'role', 'authenticated')::text, false);
set role authenticated;
select public.record_workflow_correction('${org}', 'CASECONC', 'transient_cleared', 'verified', null, false);
commit;
`;
}

function fixtureSql(org, admin) {
  return `
begin;
insert into auth.users (id, email, raw_user_meta_data)
values ('${admin}', 'rec-${admin}@example.test', '{"display_name":"Fictional Recovery Admin"}'::jsonb);
insert into public.organizations (id, name, display_name)
values ('${org}', 'rec-${org.slice(0, 8)}', 'Recovery Race');
insert into public.organization_members (organization_id, profile_id, role, status)
values ('${org}', '${admin}', 'administrator', 'active');
insert into public.workflow_worker_scopes (organization_id, activation_approved) values ('${org}', true);
set role workflow_worker;
select public.worker_enqueue_job('${org}', 'CASECONC', 'pa_requirement');
select public.worker_claim_next_job('${org}');
reset role;
update public.workflow_jobs
set state = 'retry_wait', failure_category = 'transient', lease_token = null, lease_expires_at = null,
    next_attempt_at = now() + interval '1 hour'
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
create temp table recovery_proof (label text primary key, detail text not null);
grant all on table recovery_proof to workflow_worker, authenticated;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_manager uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_member uuid;
  v_job uuid;
  v_token uuid;
  v_count integer;
  v_text text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'rec-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Recovery Admin"}'::jsonb),
    (v_manager, 'rec-manager-' || v_manager || '@example.test', '{"display_name":"Fictional Recovery Manager"}'::jsonb),
    (v_other, 'rec-other-' || v_other || '@example.test', '{"display_name":"Fictional Recovery Other"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'rec-a-' || left(v_org_a::text, 8), 'Recovery A'),
    (v_org_b, 'rec-b-' || left(v_org_b::text, 8), 'Recovery B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_manager, 'manager', 'active'),
    (v_org_b, v_other, 'administrator', 'active');
  select id into v_member from public.organization_members
  where organization_id = v_org_a and profile_id = v_admin;
  insert into public.workflow_worker_scopes (organization_id, activation_approved) values (v_org_a, true);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASETRANS', 'pa_requirement');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'retry', 'requirement_recorded', 'transient', null);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASETRANS', 'transient_cleared', 'verified', null, false);
  perform public.record_workflow_correction(v_org_a, 'CASETRANS', 'transient_cleared', 'verified', null, false);
  reset role;
  select state into v_text from public.workflow_jobs where id = v_job;
  insert into recovery_proof values ('transient-state', v_text);
  select count(*) into v_count from public.workflow_rule_events
  where organization_id = v_org_a and action = 'automated_recovery';
  insert into recovery_proof values ('automated-once', v_count::text);
  insert into recovery_proof values ('automated-twice', v_count::text);
  update public.workflow_jobs
  set state = 'completed', outcome_code = 'requirement_recorded', failure_category = null
  where id = v_job and state = 'pending';
  begin
    insert into public.workflow_corrections (
      organization_id, case_anchor, correction_kind, eligibility, documentation,
      reauthorization_recorded, actor_member_id, provenance
    ) values (
      v_org_a, 'CASETRANS', 'transient_cleared', 'verified', null, false, v_member, 'payer_verified'
    );
    v_text := 'allowed';
  exception when check_violation then
    v_text := 'denied';
  end;
  insert into recovery_proof values ('payer-provenance', v_text);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASESTALE', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'eligibility_verified', 'missing_eligibility', null);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASESTALE', 'eligibility_corrected', 'verified', null, false);
  perform public.resume_verified_workflow(v_org_a, v_job);
  perform public.record_workflow_correction(v_org_a, 'CASESTALE', 'eligibility_corrected', 'missing', null, false);
  reset role;
  select state into v_text from public.workflow_jobs
  where organization_id = v_org_a and idempotency_key = 'pa_requirement-CASESTALE';
  insert into recovery_proof values ('child-state', v_text);
  select failure_category into v_text from public.workflow_jobs
  where organization_id = v_org_a and idempotency_key = 'pa_requirement-CASESTALE';
  insert into recovery_proof values ('child-failure', v_text);
  select count(*) into v_count from public.workflow_exception_events
  where organization_id = v_org_a and action = 'reopened';
  insert into recovery_proof values ('reopened', v_count::text);
  select count(*) into v_count from public.workflow_rule_events
  where organization_id = v_org_a and case_anchor = 'CASESTALE' and action = 'blocked_recovery';
  insert into recovery_proof values ('blocked-once', v_count::text);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASESTALE', 'eligibility_corrected', 'missing', null, false);
  reset role;
  select count(*) into v_count from public.workflow_rule_events
  where organization_id = v_org_a and case_anchor = 'CASESTALE' and action = 'blocked_recovery';
  insert into recovery_proof values ('blocked-twice', v_count::text);
  select bool_and(authorizes_treatment)::text into v_text from public.workflow_jobs where organization_id = v_org_a;
  insert into recovery_proof values ('authorizes-treatment', v_text);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASELEASE', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASELEASE', 'eligibility_corrected', 'outdated', null, false);
  reset role;
  select state into v_text from public.workflow_jobs where id = v_job;
  insert into recovery_proof values ('lease-state', v_text);
  select case when lease_token is null then 'no' else 'yes' end into v_text from public.workflow_jobs where id = v_job;
  insert into recovery_proof values ('lease-held', v_text);
  set role workflow_worker;
  begin
    perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', 'eligibility_verified', null, 'pa_requirement');
    v_text := 'allowed';
  exception when invalid_parameter_value then
    v_text := 'denied';
  end;
  reset role;
  insert into recovery_proof values ('finish-denied', v_text);
  select state into v_text from public.workflow_jobs where id = v_job;
  insert into recovery_proof values ('lease-after-finish', v_text);

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.workflow_rule_events;
  reset role;
  insert into recovery_proof values ('other-visible', v_count::text);

  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_manager, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.record_workflow_correction(v_org_a, 'CASELEASE', 'eligibility_corrected', 'verified', null, false);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into recovery_proof values ('manager-record', v_text);
  begin
    insert into public.workflow_rule_events (
      organization_id, case_anchor, rule_version, action, detail
    ) values (v_org_a, 'CASELEASE', '2026-11-08.1', 'evaluated', 'not_payer_verified');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into recovery_proof values ('direct-event', v_text);
  reset role;

  begin
    update public.workflow_rule_events set detail = 'transient' where organization_id = v_org_a;
    v_text := 'allowed';
  exception when object_not_in_prerequisite_state then
    v_text := 'denied';
  end;
  insert into recovery_proof values ('audit-update', v_text);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEROLL', 'documentation_check');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'retry', 'documentation_ready', 'transient', null);
  reset role;
  begin
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.record_workflow_correction(v_org_a, 'CASEROLL', 'transient_cleared', 'verified', null, false);
    raise exception 'force rollback' using errcode = 'P0001';
  exception when raise_exception then
    null;
  end;
  reset role;
  select state into v_text from public.workflow_jobs where id = v_job;
  insert into recovery_proof values ('rollback-state', v_text);
  select count(*) into v_count from public.workflow_rule_events where case_anchor = 'CASEROLL';
  insert into recovery_proof values ('rollback-events', v_count::text);
end;
$proof$;
select label || '|' || detail from recovery_proof order by label;
rollback;
`;
}
