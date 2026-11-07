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
if (process.env.SHIFTMESH_REQUIRE_LOCAL_DB === "1" && !ready) {
  throw new Error("Disposable local database is not running");
}

test(
  "service facts stay nullable, organization-scoped, and hidden from schedulers",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const output = psql(proofSql());
    for (const expected of [
      "null-procedure|null",
      "null-date|null",
      "coded-procedure|99214",
      "coded-date|2026-04-02",
      "eligibility|active",
      "invalid-code|rejected",
      "scheduler-count|0",
      "other-org-count|0",
      "unchanged|true",
    ]) {
      assert.match(output, new RegExp(expected.replace("|", "\\|")));
    }
  },
);

function proofSql() {
  return `
begin;
create temp table packet_proof (label text primary key, detail text not null);
grant all on table packet_proof to authenticated;
do $packet$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_scheduler uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_patient uuid := gen_random_uuid();
  v_coverage uuid := gen_random_uuid();
  v_plain uuid := gen_random_uuid();
  v_coded uuid := gen_random_uuid();
  v_before timestamptz;
  v_after timestamptz;
  v_code text;
  v_date text;
  v_eligibility text;
  v_count integer;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'packet-admin-' || v_admin || '@example.test', '{"display_name":"Packet Admin"}'::jsonb),
    (v_scheduler, 'packet-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Packet Scheduler"}'::jsonb),
    (v_other, 'packet-other-' || v_other || '@example.test', '{"display_name":"Packet Other"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'packet-a-' || left(v_org_a::text, 8), 'Packet A'),
    (v_org_b, 'packet-b-' || left(v_org_b::text, 8), 'Packet B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active'),
    (v_org_b, v_other, 'vob_pa_specialist', 'active');
  insert into public.patients (id, organization_id, patient_code, display_name, program)
  values (v_patient, v_org_a, 'SM-5501', 'Fictional Packet Patient', 'Medication management');
  insert into public.insurance_coverages (
    id, organization_id, patient_id, payer_name, member_id, coverage_rank, eligibility_status, effective_on
  ) values (
    v_coverage, v_org_a, v_patient, 'Fictional Payer A', 'FICTIONAL-PACKET', 1, 'active', date '2026-01-01'
  );
  insert into public.prior_authorization_cases (
    id, organization_id, case_code, patient_id, coverage_id, service_name,
    queue_status, current_stage, priority, pa_requirement
  ) values (
    v_plain, v_org_a, 'PA-5501', v_patient, v_coverage, 'Medication management',
    'documentation_required', 1, 'normal', 'unknown'
  );
  insert into public.prior_authorization_cases (
    id, organization_id, case_code, patient_id, coverage_id, service_name,
    procedure_code, service_on, queue_status, current_stage, priority, pa_requirement
  ) values (
    v_coded, v_org_a, 'PA-5502', v_patient, v_coverage, 'Medication management',
    '99214', date '2026-04-02', 'documentation_required', 1, 'normal', 'unknown'
  );
  begin
    insert into public.prior_authorization_cases (
      id, organization_id, case_code, patient_id, coverage_id, service_name,
      procedure_code, queue_status, current_stage, priority, pa_requirement
    ) values (
      gen_random_uuid(), v_org_a, 'PA-5503', v_patient, v_coverage, 'Medication management',
      'nope', 'documentation_required', 1, 'normal', 'unknown'
    );
    insert into packet_proof values ('invalid-code', 'accepted');
  exception
    when check_violation then
      insert into packet_proof values ('invalid-code', 'rejected');
  end;
  select updated_at into v_before from public.prior_authorization_cases where id = v_coded;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select procedure_code, service_on::text into v_code, v_date
  from public.prior_authorization_cases where id = v_plain;
  insert into packet_proof values ('null-procedure', coalesce(v_code, 'null'));
  insert into packet_proof values ('null-date', coalesce(v_date, 'null'));
  select procedure_code, service_on::text into v_code, v_date
  from public.prior_authorization_cases where id = v_coded;
  insert into packet_proof values ('coded-procedure', coalesce(v_code, 'null'));
  insert into packet_proof values ('coded-date', coalesce(v_date, 'null'));
  select eligibility_status::text into v_eligibility
  from public.insurance_coverages where id = v_coverage;
  insert into packet_proof values ('eligibility', coalesce(v_eligibility, 'null'));
  reset role;

  perform set_config('request.jwt.claim.sub', v_scheduler::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_scheduler, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.prior_authorization_cases
  where id in (v_plain, v_coded);
  insert into packet_proof values ('scheduler-count', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.prior_authorization_cases
  where id in (v_plain, v_coded);
  insert into packet_proof values ('other-org-count', v_count::text);
  reset role;

  select updated_at into v_after from public.prior_authorization_cases where id = v_coded;
  insert into packet_proof values ('unchanged', (v_before = v_after)::text);
end;
$packet$;
select label || '|' || detail from packet_proof order by label;
rollback;
`;
}
