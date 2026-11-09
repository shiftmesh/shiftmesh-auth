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
  "verified corrections resume a blocked workflow once",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const proof = rows(psql(proofSql()));
    const expected = {
      "awaiting-before-evidence": "awaiting_evidence",
      "stale-posture": "still_blocked",
      "stale-resume": "still_blocked",
      "ready-before-resume": "ready_for_reevaluation",
      "ready-state": "needs_review",
      resumed: "resumed",
      "resume-replay": "replay",
      "next-jobs": "1",
      "verified-resolution": "verified_evidence",
      "authorizes-treatment": "false",
      "evidence-events": "1",
      "wrong-kind": "still_blocked",
      "conflict-stale": "still_blocked",
      "conflict-resumed": "resumed",
      "documentation-stale": "still_blocked",
      "documentation-resumed": "resumed",
      "monitoring-next": "0",
      "transient-resumed": "replay",
      "transient-state": "pending",
      "transient-next": "0",
      "transient-replay": "replay",
      "permanent-resume": "blocked",
      "admin-close": "administratively_closed",
      "admin-evidence": "",
      "admin-resume": "awaiting_evidence",
      "admin-state": "needs_review",
      "admin-survives-touch": "authorized",
      "worker-record": "denied",
      "manager-resume": "denied",
      "scheduler-record": "denied",
      "forged-record": "denied",
      "other-visible": "0",
      "direct-insert": "denied",
      "audit-update": "denied",
      "lease-held": "lease",
      "rollback-corrections": "0",
      "rollback-jobs": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(proof.get(label), detail, label);
    }
  },
);

test(
  "two concurrent resumes enqueue one downstream job",
  { skip: ready ? false : "local Supabase database is not running" },
  async () => {
    const org = randomUUID();
    const admin = randomUUID();
    await psqlAsync(fixtureSql(org, admin));
    try {
      const job = (
        await psqlAsync(
          `select id::text from public.workflow_jobs where organization_id = '${org}' and state = 'needs_review';`,
        )
      ).trim();
      const results = (
        await Promise.all([resumeSql(org, admin, job), resumeSql(org, admin, job)].map((sql) => psqlAsync(sql)))
      )
        .map((value) => value.trim().split("\n").at(-1))
        .sort();
      assert.deepEqual(results, ["replay", "resumed"]);
      const nextJobs = (
        await psqlAsync(
          `select count(*)::text from public.workflow_jobs where organization_id = '${org}' and idempotency_key = 'pa_requirement-CASECONC';`,
        )
      ).trim();
      assert.equal(nextJobs, "1");
      const resolution = (
        await psqlAsync(
          `select resolution from public.workflow_exceptions where organization_id = '${org}' and category = 'missing_eligibility';`,
        )
      ).trim();
      assert.equal(resolution, "verified_evidence");
    } finally {
      await psqlAsync(cleanupSql(org, admin));
    }
  },
);

function resumeSql(org, admin, job) {
  return `
begin;
select set_config('request.jwt.claim.sub', '${admin}', false);
select set_config('request.jwt.claims', json_build_object('sub', '${admin}', 'role', 'authenticated')::text, false);
set role authenticated;
select public.resume_verified_workflow('${org}', '${job}');
commit;
`;
}

function fixtureSql(org, admin) {
  return `
begin;
insert into auth.users (id, email, raw_user_meta_data)
values ('${admin}', 'resume-${admin}@example.test', '{"display_name":"Fictional Resume Admin"}'::jsonb);
insert into public.organizations (id, name, display_name)
values ('${org}', 'resume-${org.slice(0, 8)}', 'Resume Race');
insert into public.organization_members (organization_id, profile_id, role, status)
values ('${org}', '${admin}', 'administrator', 'active');
insert into public.workflow_worker_scopes (organization_id, activation_approved) values ('${org}', true);
set role workflow_worker;
select public.worker_enqueue_job('${org}', 'CASECONC', 'eligibility_verification');
select public.worker_claim_next_job('${org}');
reset role;
update public.workflow_jobs
set state = 'needs_review', failure_category = 'missing_eligibility', lease_token = null, lease_expires_at = null
where organization_id = '${org}';
select set_config('request.jwt.claim.sub', '${admin}', true);
select set_config('request.jwt.claims', json_build_object('sub', '${admin}', 'role', 'authenticated')::text, true);
set role authenticated;
select public.record_workflow_correction('${org}', 'CASECONC', 'eligibility_corrected', 'verified', null, false);
reset role;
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
create temp table resume_proof (label text primary key, detail text not null);
grant all on table resume_proof to workflow_worker, authenticated;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_manager uuid := gen_random_uuid();
  v_scheduler uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_job uuid;
  v_token uuid;
  v_count integer;
  v_text text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'resume-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Resume Admin"}'::jsonb),
    (v_manager, 'resume-manager-' || v_manager || '@example.test', '{"display_name":"Fictional Resume Manager"}'::jsonb),
    (v_scheduler, 'resume-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Fictional Resume Scheduler"}'::jsonb),
    (v_other, 'resume-other-' || v_other || '@example.test', '{"display_name":"Fictional Resume Other"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'resume-a-' || left(v_org_a::text, 8), 'Resume A'),
    (v_org_b, 'resume-b-' || left(v_org_b::text, 8), 'Resume B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_manager, 'manager', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active'),
    (v_org_b, v_other, 'administrator', 'active');
  insert into public.workflow_worker_scopes (organization_id, activation_approved) values (v_org_a, true);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEELIG', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'eligibility_verified', 'missing_eligibility', null);
  reset role;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('awaiting-before-evidence', v_text);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASEELIG', 'eligibility_corrected', 'outdated', null, false);
  select resume_posture into v_text from public.workflow_exceptions where workflow_job_id = v_job;
  reset role;
  insert into resume_proof values ('stale-posture', v_text);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('stale-resume', v_text);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASEELIG', 'eligibility_corrected', 'verified', null, false);
  select resume_posture into v_text from public.workflow_exceptions where workflow_job_id = v_job and resolved_at is null;
  select state into v_text from public.workflow_jobs where id = v_job;
  reset role;
  insert into resume_proof values ('ready-state', v_text);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select resume_posture into v_text from public.workflow_exceptions where workflow_job_id = v_job and resolved_at is null;
  reset role;
  insert into resume_proof values ('ready-before-resume', v_text);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('resumed', v_text);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('resume-replay', v_text);
  select count(*) into v_count from public.workflow_jobs
  where organization_id = v_org_a and idempotency_key = 'pa_requirement-CASEELIG';
  insert into resume_proof values ('next-jobs', v_count::text);
  select coalesce((
    select resolution
    from public.workflow_exceptions
    where workflow_job_id = v_job and category = 'missing_eligibility'
  ), 'missing') into v_text;
  insert into resume_proof values ('verified-resolution', v_text);
  select authorizes_treatment::text into v_text from public.workflow_jobs where id = v_job;
  insert into resume_proof values ('authorizes-treatment', v_text);
  select count(*) into v_count from public.workflow_exception_events
  where organization_id = v_org_a and action = 'evidence_verified';
  insert into resume_proof values ('evidence-events', v_count::text);
  update public.workflow_jobs
  set state = 'completed', outcome_code = 'requirement_recorded', failure_category = null
  where organization_id = v_org_a and state = 'pending';

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEKIND', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'eligibility_verified', 'missing_eligibility', null);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASEKIND', 'documentation_completed', 'verified', 'ready', false);
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('wrong-kind', v_text);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASECONF', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'eligibility_verified', 'conflicting_eligibility', null);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASECONF', 'conflict_resolved', 'conflicting', null, false);
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('conflict-stale', v_text);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASECONF', 'conflict_resolved', 'verified', null, false);
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('conflict-resumed', v_text);
  update public.workflow_jobs
  set state = 'completed', outcome_code = 'requirement_recorded', failure_category = null
  where organization_id = v_org_a and state = 'pending';

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEDOC', 'documentation_check');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'documentation_ready', 'missing_documentation', null);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASEDOC', 'documentation_completed', 'verified', 'missing', false);
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('documentation-stale', v_text);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASEDOC', 'documentation_completed', 'verified', 'ready', false);
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('documentation-resumed', v_text);
  update public.workflow_jobs
  set state = 'completed', outcome_code = 'packet_prepared', failure_category = null
  where organization_id = v_org_a and state = 'pending';

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEMON', 'authorization_monitoring');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'monitored', 'missing_documentation', null);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASEMON', 'documentation_completed', 'verified', 'ready', false);
  perform public.resume_verified_workflow(v_org_a, v_job);
  reset role;
  select count(*) into v_count from public.workflow_jobs
  where organization_id = v_org_a and idempotency_key = 'reauthorization-CASEMON';
  insert into resume_proof values ('monitoring-next', v_count::text);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASETRANS', 'pa_requirement');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'retry', 'requirement_recorded', 'transient', null);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASETRANS', 'transient_cleared', 'verified', null, false);
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('transient-resumed', v_text);
  select state into v_text from public.workflow_jobs where id = v_job;
  insert into resume_proof values ('transient-state', v_text);
  select count(*) into v_count from public.workflow_jobs
  where organization_id = v_org_a and idempotency_key = 'documentation_check-CASETRANS';
  insert into resume_proof values ('transient-next', v_count::text);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('transient-replay', v_text);
  update public.workflow_jobs
  set state = 'completed', outcome_code = 'requirement_recorded', failure_category = null
  where id = v_job and state = 'pending';

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEPERM', 'packet_preparation');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'permanent', 'packet_prepared', 'permanent', null);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.resume_verified_workflow(v_org_a, v_job);
    v_text := 'allowed';
  exception when invalid_parameter_value then
    v_text := 'blocked';
  end;
  reset role;
  insert into resume_proof values ('permanent-resume', v_text);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEADMIN', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'eligibility_verified', 'missing_eligibility', null);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select public.resolve_workflow_exception(v_org_a, id) into v_text
  from public.workflow_exceptions
  where workflow_job_id = v_job and category = 'missing_eligibility';
  reset role;
  insert into resume_proof values ('admin-close', v_text);
  select coalesce(evidence_verified_at::text, '') into v_text
  from public.workflow_exceptions where workflow_job_id = v_job;
  insert into resume_proof values ('admin-evidence', v_text);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select public.resume_verified_workflow(v_org_a, v_job) into v_text;
  reset role;
  insert into resume_proof values ('admin-resume', v_text);
  select state into v_text from public.workflow_jobs where id = v_job;
  insert into resume_proof values ('admin-state', v_text);
  update public.workflow_jobs set updated_at = now() where id = v_job;
  select resolution into v_text from public.workflow_exceptions where workflow_job_id = v_job;
  insert into resume_proof values ('admin-survives-touch', v_text);

  set role workflow_worker;
  begin
    perform public.record_workflow_correction(v_org_a, 'CASEADMIN', 'eligibility_corrected', 'verified', null, false);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into resume_proof values ('worker-record', v_text);

  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_manager, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.resume_verified_workflow(v_org_a, v_job);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into resume_proof values ('manager-resume', v_text);

  perform set_config('request.jwt.claim.sub', v_scheduler::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_scheduler, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.record_workflow_correction(v_org_a, 'CASEADMIN', 'eligibility_corrected', 'verified', null, false);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into resume_proof values ('scheduler-record', v_text);

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.record_workflow_correction(v_org_a, 'CASEADMIN', 'eligibility_corrected', 'verified', null, false);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  select count(*) into v_count from public.workflow_corrections;
  reset role;
  insert into resume_proof values ('forged-record', v_text);
  insert into resume_proof values ('other-visible', v_count::text);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into public.workflow_corrections (
      organization_id, case_anchor, correction_kind, eligibility, documentation,
      reauthorization_recorded, actor_member_id
    ) values (
      v_org_a, 'CASEADMIN', 'eligibility_corrected', 'verified', null, false, v_admin
    );
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into resume_proof values ('direct-insert', v_text);

  begin
    update public.workflow_corrections set eligibility = 'missing' where organization_id = v_org_a;
    v_text := 'allowed';
  exception when object_not_in_prerequisite_state then
    v_text := 'denied';
  end;
  insert into resume_proof values ('audit-update', v_text);

  update public.workflow_jobs
  set state = 'completed', outcome_code = 'monitored', failure_category = null
  where organization_id = v_org_a and state in ('pending', 'retry_wait');
  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASELEASE', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  reset role;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.resume_verified_workflow(v_org_a, v_job);
    v_text := 'allowed';
  exception when insufficient_privilege then
    if sqlerrm = 'workflow lease is held' then
      v_text := 'lease';
    else
      v_text := 'denied';
    end if;
  end;
  reset role;
  insert into resume_proof values ('lease-held', v_text);

  set role workflow_worker;
  begin
    select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASE0099', 'eligibility_verification');
    select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
    perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'eligibility_verified', 'missing_eligibility', null);
    reset role;
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.record_workflow_correction(v_org_a, 'CASE0099', 'eligibility_corrected', 'verified', null, false);
    perform public.resume_verified_workflow(v_org_a, v_job);
    raise exception 'force rollback' using errcode = 'P0001';
  exception when raise_exception then
    null;
  end;
  reset role;
  select count(*) into v_count from public.workflow_corrections where case_anchor = 'CASE0099';
  insert into resume_proof values ('rollback-corrections', v_count::text);
  select count(*) into v_count from public.workflow_jobs where case_anchor = 'CASE0099';
  insert into resume_proof values ('rollback-jobs', v_count::text);
end;
$proof$;
select label || '|' || detail from resume_proof order by label;
rollback;
`;
}
