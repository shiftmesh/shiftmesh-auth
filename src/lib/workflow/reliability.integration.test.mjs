import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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
  "a synthetic workflow reaches monitoring and the eligibility queue read stays empty",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const proof = rows(psql(proofSql()));
    const expected = {
      "eligibility-read": "0",
      "chain-jobs": "6",
      "chain-completed": "6",
      "chain-flags": "0",
      "chain-replay": "replay",
      "missing-open": "1",
      "resumed-resolution": "verified_evidence",
      "stale-child": "needs_review",
      "other-jobs": "0",
      "other-exceptions": "0",
      "manager-record": "denied",
      "audit-update": "denied",
      "rollback-jobs": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(proof.get(label), detail, label);
    }
  },
);

function proofSql() {
  return `
begin;
create temp table reliability_proof (label text primary key, detail text not null);
grant all on table reliability_proof to workflow_worker, authenticated;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_manager uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_job uuid;
  v_token uuid;
  v_count integer;
  v_text text;
  v_stage text;
  v_code text;
  v_next text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'rel-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Reliability Admin"}'::jsonb),
    (v_manager, 'rel-manager-' || v_manager || '@example.test', '{"display_name":"Fictional Reliability Manager"}'::jsonb),
    (v_other, 'rel-other-' || v_other || '@example.test', '{"display_name":"Fictional Reliability Other"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'rel-a-' || left(v_org_a::text, 8), 'Reliability A'),
    (v_org_b, 'rel-b-' || left(v_org_b::text, 8), 'Reliability B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_manager, 'manager', 'active'),
    (v_org_b, v_other, 'administrator', 'active');
  insert into public.workflow_worker_scopes (organization_id, activation_approved) values (v_org_a, true);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.eligibility_automation_exceptions;
  reset role;
  insert into reliability_proof values ('eligibility-read', v_count::text);

  set role workflow_worker;
  perform public.worker_enqueue_job(v_org_a, 'CASECHAIN', 'eligibility_verification');
  for v_stage, v_code, v_next in
    select stage, code, next_stage from (values
      ('eligibility_verification', 'eligibility_verified', 'pa_requirement'),
      ('pa_requirement', 'requirement_recorded', 'documentation_check'),
      ('documentation_check', 'documentation_ready', 'packet_preparation'),
      ('packet_preparation', 'packet_prepared', 'authorization_monitoring'),
      ('authorization_monitoring', 'monitored', 'reauthorization'),
      ('reauthorization', 'reauthorization_prepared', null)
    ) as steps(stage, code, next_stage)
  loop
    select result_job_id, result_lease_token into v_job, v_token from public.worker_claim_next_job(v_org_a);
    perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, v_next);
  end loop;
  select result_outcome into v_text from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', 'reauthorization_prepared', null, null);
  reset role;
  insert into reliability_proof values ('chain-replay', v_text);
  select count(*) into v_count from public.workflow_jobs where organization_id = v_org_a and case_anchor = 'CASECHAIN';
  insert into reliability_proof values ('chain-jobs', v_count::text);
  select count(*) into v_count from public.workflow_jobs
  where organization_id = v_org_a and case_anchor = 'CASECHAIN' and state = 'completed';
  insert into reliability_proof values ('chain-completed', v_count::text);
  select count(*) into v_count from public.workflow_jobs
  where organization_id = v_org_a and (authorizes_treatment or submits_to_payer or records_payer_decision);
  insert into reliability_proof values ('chain-flags', v_count::text);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASEFAIL', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'needs_review', 'eligibility_verified', 'missing_eligibility', null);
  reset role;
  select count(*) into v_count from public.workflow_exceptions
  where workflow_job_id = v_job and resolved_at is null;
  insert into reliability_proof values ('missing-open', v_count::text);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASEFAIL', 'eligibility_corrected', 'verified', null, false);
  perform public.resume_verified_workflow(v_org_a, v_job);
  select resolution into v_text from public.workflow_exceptions
  where workflow_job_id = v_job and category = 'missing_eligibility';
  reset role;
  insert into reliability_proof values ('resumed-resolution', v_text);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.record_workflow_correction(v_org_a, 'CASEFAIL', 'eligibility_corrected', 'missing', null, false);
  reset role;
  select state into v_text from public.workflow_jobs
  where organization_id = v_org_a and idempotency_key = 'pa_requirement-CASEFAIL';
  insert into reliability_proof values ('stale-child', v_text);

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.workflow_jobs;
  insert into reliability_proof values ('other-jobs', v_count::text);
  select count(*) into v_count from public.workflow_exceptions;
  reset role;
  insert into reliability_proof values ('other-exceptions', v_count::text);

  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_manager, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.record_workflow_correction(v_org_a, 'CASEFAIL', 'eligibility_corrected', 'verified', null, false);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into reliability_proof values ('manager-record', v_text);

  begin
    update public.workflow_rule_events set detail = 'transient' where organization_id = v_org_a;
    v_text := 'allowed';
  exception when object_not_in_prerequisite_state then
    v_text := 'denied';
  end;
  insert into reliability_proof values ('audit-update', v_text);

  set role workflow_worker;
  begin
    perform public.worker_enqueue_job(v_org_a, 'CASEROLL', 'eligibility_verification');
    select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
    raise exception 'force rollback' using errcode = 'P0001';
  exception when raise_exception then
    null;
  end;
  reset role;
  select count(*) into v_count from public.workflow_jobs where case_anchor = 'CASEROLL';
  insert into reliability_proof values ('rollback-jobs', v_count::text);
end;
$proof$;
select label || '|' || detail from reliability_proof order by label;
rollback;
`;
}
