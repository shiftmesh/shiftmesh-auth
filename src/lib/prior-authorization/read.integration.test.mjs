import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

const DATABASE = "supabase_db_workspace";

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

const ready = localDatabaseReady();

test(
  "prior authorization reads stay in the operational organization and roll back",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const output = psql(proofSql());
    for (const expected of [
      "own-count|2",
      "missing-approved|null",
      "missing-used|null",
      "denial-approved|0",
      "denial-used|0",
      "scheduler-count|0",
      "other-org-visible|0",
      "other-org-own|1",
      "unchanged|true",
    ]) {
      assert.match(output, new RegExp(expected.replace("|", "\\|")));
    }
  },
);

function proofSql() {
  return `
begin;
create temp table pa_read_proof (
  label text primary key,
  detail text not null
);
grant all on table pa_read_proof to authenticated;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_scheduler uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_patient_a uuid := gen_random_uuid();
  v_patient_b uuid := gen_random_uuid();
  v_coverage_a uuid := gen_random_uuid();
  v_coverage_b uuid := gen_random_uuid();
  v_missing uuid := gen_random_uuid();
  v_denied uuid := gen_random_uuid();
  v_foreign uuid := gen_random_uuid();
  v_before timestamptz;
  v_after timestamptz;
  v_count integer;
  v_approved text;
  v_used text;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_admin, 'pa-read-admin-' || v_admin || '@example.test', '{"display_name":"Fictional PA Admin"}'::jsonb),
    (v_scheduler, 'pa-read-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Fictional PA Scheduler"}'::jsonb),
    (v_other, 'pa-read-other-' || v_other || '@example.test', '{"display_name":"Fictional PA Other"}'::jsonb);
  insert into public.organizations (id, name, display_name)
  values
    (v_org_a, 'pa-read-a-' || left(v_org_a::text, 8), 'PA Read A'),
    (v_org_b, 'pa-read-b-' || left(v_org_b::text, 8), 'PA Read B');
  insert into public.organization_members (organization_id, profile_id, role, status)
  values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active'),
    (v_org_b, v_other, 'vob_pa_specialist', 'active');
  insert into public.patients (id, organization_id, patient_code, display_name, program)
  values
    (v_patient_a, v_org_a, 'SM-9801', 'Fictional PA Patient A', 'TMS'),
    (v_patient_b, v_org_b, 'SM-9802', 'Fictional PA Patient B', 'TMS');
  insert into public.insurance_coverages (
    id, organization_id, patient_id, payer_name, member_id, coverage_rank, eligibility_status, effective_on
  ) values
    (v_coverage_a, v_org_a, v_patient_a, 'Fictional Payer', 'FICTIONAL-PA-A', 1, 'active', date '2026-01-01'),
    (v_coverage_b, v_org_b, v_patient_b, 'Fictional Payer', 'FICTIONAL-PA-B', 1, 'active', date '2026-01-01');
  insert into public.prior_authorization_cases (
    id, organization_id, case_code, patient_id, coverage_id, service_name,
    queue_status, current_stage, priority, pa_requirement
  ) values
    (v_missing, v_org_a, 'PA-9801', v_patient_a, v_coverage_a, 'TMS', 'documentation_required', 1, 'normal', 'unknown'),
    (v_denied, v_org_a, 'PA-9802', v_patient_a, v_coverage_a, 'Spravato', 'documentation_required', 1, 'normal', 'unknown'),
    (v_foreign, v_org_b, 'PA-9801', v_patient_b, v_coverage_b, 'Psychological testing', 'documentation_required', 1, 'normal', 'unknown');
  delete from public.pa_decisions where prior_authorization_case_id = v_missing;
  delete from public.pa_utilization where prior_authorization_case_id = v_missing;
  insert into public.pa_decisions (
    organization_id, prior_authorization_case_id, kind, decision_on, approved_units
  ) values (
    v_org_a, v_denied, 'denied', date '2026-11-02', 0
  );
  insert into public.pa_decisions (
    organization_id, prior_authorization_case_id, kind, decision_on, approved_units, effective_on, expiration_on
  ) values (
    v_org_b, v_foreign, 'approved', date '2026-11-02', 4, date '2026-11-01', date '2027-01-01'
  );
  update public.pa_utilization
  set used_units = 1
  where prior_authorization_case_id = v_foreign;

  select updated_at into v_before from public.prior_authorization_cases where id = v_missing;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.prior_authorization_cases;
  insert into pa_read_proof values ('own-count', v_count::text);
  select coalesce(d.approved_units::text, 'null') into v_approved
  from public.prior_authorization_cases c
  left join public.pa_decisions d
    on d.prior_authorization_case_id = c.id and d.superseded_at is null
  where c.id = v_missing;
  insert into pa_read_proof values ('missing-approved', v_approved);
  select coalesce(u.used_units::text, 'null') into v_used
  from public.prior_authorization_cases c
  left join public.pa_utilization u on u.prior_authorization_case_id = c.id
  where c.id = v_missing;
  insert into pa_read_proof values ('missing-used', v_used);
  select d.approved_units::text into v_approved
  from public.pa_decisions d
  where d.prior_authorization_case_id = v_denied and d.superseded_at is null;
  insert into pa_read_proof values ('denial-approved', v_approved);
  select u.used_units::text into v_used
  from public.pa_utilization u
  where u.prior_authorization_case_id = v_denied;
  insert into pa_read_proof values ('denial-used', v_used);
  select count(*) into v_count from public.prior_authorization_cases where id = v_foreign;
  insert into pa_read_proof values ('other-org-visible', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_scheduler::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_scheduler, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.prior_authorization_cases;
  insert into pa_read_proof values ('scheduler-count', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.prior_authorization_cases where organization_id = v_org_b;
  insert into pa_read_proof values ('other-org-own', v_count::text);
  reset role;

  select updated_at into v_after from public.prior_authorization_cases where id = v_missing;
  insert into pa_read_proof values ('unchanged', (v_before = v_after)::text);
end;
$proof$;
select label || '|' || detail from pa_read_proof order by label;
rollback;
`;
}

test(
  "a case past the first 1000 queue rows is still readable in its organization",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const output = psql(beyondLimitSql());
    for (const expected of [
      "queue-includes-last|0",
      "direct-own|1",
      "direct-kind|none",
      "scheduler-direct|0",
      "other-org-direct|0",
    ]) {
      assert.match(output, new RegExp(expected.replace("|", "\\|")));
    }
  },
);

function beyondLimitSql() {
  return `
begin;
create temp table pa_limit_proof (
  label text primary key,
  detail text not null
);
grant all on table pa_limit_proof to authenticated;
do $limit$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_scheduler uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_patient uuid := gen_random_uuid();
  v_coverage uuid := gen_random_uuid();
  v_count integer;
  v_kind text;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_admin, 'pa-limit-admin-' || v_admin || '@example.test', '{"display_name":"Limit Admin"}'::jsonb),
    (v_scheduler, 'pa-limit-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Limit Scheduler"}'::jsonb),
    (v_other, 'pa-limit-other-' || v_other || '@example.test', '{"display_name":"Limit Other"}'::jsonb);
  insert into public.organizations (id, name, display_name)
  values
    (v_org_a, 'pa-limit-a-' || left(v_org_a::text, 8), 'PA Limit A'),
    (v_org_b, 'pa-limit-b-' || left(v_org_b::text, 8), 'PA Limit B');
  insert into public.organization_members (organization_id, profile_id, role, status)
  values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active'),
    (v_org_b, v_other, 'vob_pa_specialist', 'active');
  insert into public.patients (id, organization_id, patient_code, display_name, program)
  values (v_patient, v_org_a, 'SM-1001', 'Fictional Limit Patient', 'TMS');
  insert into public.insurance_coverages (
    id, organization_id, patient_id, payer_name, member_id, coverage_rank, eligibility_status, effective_on
  ) values (
    v_coverage, v_org_a, v_patient, 'Fictional Payer', 'FICTIONAL-LIMIT', 1, 'active', date '2026-01-01'
  );
  insert into public.prior_authorization_cases (
    organization_id, case_code, patient_id, coverage_id, service_name,
    queue_status, current_stage, priority, pa_requirement
  )
  select
    v_org_a,
    'PA-' || lpad(i::text, 4, '0'),
    v_patient,
    v_coverage,
    'TMS',
    'documentation_required',
    1,
    'normal',
    'unknown'
  from generate_series(1, 1001) as i;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count
  from (
    select case_code
    from public.prior_authorization_cases
    order by case_code
    limit 1000
  ) queued
  where queued.case_code = 'PA-1001';
  insert into pa_limit_proof values ('queue-includes-last', v_count::text);
  select count(*) into v_count
  from public.prior_authorization_cases
  where organization_id = v_org_a and case_code = 'PA-1001';
  insert into pa_limit_proof values ('direct-own', v_count::text);
  select d.kind into v_kind
  from public.pa_decisions d
  join public.prior_authorization_cases c on c.id = d.prior_authorization_case_id
  where c.case_code = 'PA-1001' and d.superseded_at is null;
  insert into pa_limit_proof values ('direct-kind', coalesce(v_kind, 'null'));
  reset role;

  perform set_config('request.jwt.claim.sub', v_scheduler::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_scheduler, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count
  from public.prior_authorization_cases
  where case_code = 'PA-1001';
  insert into pa_limit_proof values ('scheduler-direct', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count
  from public.prior_authorization_cases
  where case_code = 'PA-1001';
  insert into pa_limit_proof values ('other-org-direct', v_count::text);
  reset role;
end;
$limit$;
select label || '|' || detail from pa_limit_proof order by label;
rollback;
`;
}
