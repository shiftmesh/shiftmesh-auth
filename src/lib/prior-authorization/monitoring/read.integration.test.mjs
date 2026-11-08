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
  "authorization dates and units stay inside the operational organization",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const output = psql(proofSql());
    for (const expected of [
      "own-expiration|2026-11-20",
      "own-approved|10",
      "own-used|4",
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
create temp table monitor_proof (label text primary key, detail text not null);
grant all on table monitor_proof to authenticated;
do $monitor$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_scheduler uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_patient uuid := gen_random_uuid();
  v_coverage uuid := gen_random_uuid();
  v_case uuid := gen_random_uuid();
  v_before timestamptz;
  v_after timestamptz;
  v_expiration text;
  v_approved text;
  v_used text;
  v_count integer;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'monitor-admin-' || v_admin || '@example.test', '{"display_name":"Monitor Admin"}'::jsonb),
    (v_scheduler, 'monitor-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Monitor Scheduler"}'::jsonb),
    (v_other, 'monitor-other-' || v_other || '@example.test', '{"display_name":"Monitor Other"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'monitor-a-' || left(v_org_a::text, 8), 'Monitor A'),
    (v_org_b, 'monitor-b-' || left(v_org_b::text, 8), 'Monitor B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active'),
    (v_org_b, v_other, 'vob_pa_specialist', 'active');
  insert into public.patients (id, organization_id, patient_code, display_name, program)
  values (v_patient, v_org_a, 'SM-7701', 'Fictional Monitor Patient', 'Medication management');
  insert into public.insurance_coverages (
    id, organization_id, patient_id, payer_name, member_id, coverage_rank, eligibility_status, effective_on
  ) values (
    v_coverage, v_org_a, v_patient, 'Fictional Payer A', 'FICTIONAL-MONITOR', 1, 'active', date '2026-01-01'
  );
  insert into public.prior_authorization_cases (
    id, organization_id, case_code, patient_id, coverage_id, service_name,
    queue_status, current_stage, priority, pa_requirement, due_on
  ) values (
    v_case, v_org_a, 'PA-7701', v_patient, v_coverage, 'Medication management',
    'documentation_required', 1, 'normal', 'unknown', date '2027-06-01'
  );
  insert into public.pa_decisions (
    organization_id, prior_authorization_case_id, kind, decision_on, approved_units, effective_on, expiration_on
  ) values (
    v_org_a, v_case, 'approved', date '2026-04-02', 10, date '2026-04-02', date '2026-11-20'
  );
  update public.pa_utilization set used_units = 4 where prior_authorization_case_id = v_case;
  select updated_at into v_before from public.prior_authorization_cases where id = v_case;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select expiration_on::text, approved_units::text into v_expiration, v_approved
  from public.pa_decisions
  where prior_authorization_case_id = v_case and superseded_at is null and kind = 'approved';
  select used_units::text into v_used from public.pa_utilization where prior_authorization_case_id = v_case;
  insert into monitor_proof values ('own-expiration', coalesce(v_expiration, 'null'));
  insert into monitor_proof values ('own-approved', coalesce(v_approved, 'null'));
  insert into monitor_proof values ('own-used', coalesce(v_used, 'null'));
  reset role;

  perform set_config('request.jwt.claim.sub', v_scheduler::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_scheduler, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.pa_decisions where prior_authorization_case_id = v_case;
  insert into monitor_proof values ('scheduler-count', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.pa_decisions where prior_authorization_case_id = v_case;
  insert into monitor_proof values ('other-org-count', v_count::text);
  reset role;

  select updated_at into v_after from public.prior_authorization_cases where id = v_case;
  insert into monitor_proof values ('unchanged', (v_before = v_after)::text);
end;
$monitor$;
select label || '|' || detail from monitor_proof order by label;
rollback;
`;
}
