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
  "documentation indicators stay in the operational organization and roll back",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const output = psql(proofSql());
    for (const expected of [
      "own-code|clinical_evaluation",
      "own-status|missing",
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
create temp table doc_proof (label text primary key, detail text not null);
grant all on table doc_proof to authenticated;
do $doc$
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
  v_code text;
  v_status text;
  v_count integer;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_admin, 'doc-admin-' || v_admin || '@example.test', '{"display_name":"Doc Admin"}'::jsonb),
    (v_scheduler, 'doc-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Doc Scheduler"}'::jsonb),
    (v_other, 'doc-other-' || v_other || '@example.test', '{"display_name":"Doc Other"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'doc-a-' || left(v_org_a::text, 8), 'Doc A'),
    (v_org_b, 'doc-b-' || left(v_org_b::text, 8), 'Doc B');
  insert into public.organization_members (organization_id, profile_id, role, status) values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active'),
    (v_org_b, v_other, 'vob_pa_specialist', 'active');
  insert into public.patients (id, organization_id, patient_code, display_name, program)
  values (v_patient, v_org_a, 'SM-4401', 'Fictional Doc Patient', 'TMS');
  insert into public.insurance_coverages (
    id, organization_id, patient_id, payer_name, member_id, coverage_rank, eligibility_status, effective_on
  ) values (
    v_coverage, v_org_a, v_patient, 'Fictional Payer A', 'FICTIONAL-DOC', 1, 'active', date '2026-01-01'
  );
  insert into public.prior_authorization_cases (
    id, organization_id, case_code, patient_id, coverage_id, service_name,
    queue_status, current_stage, priority, pa_requirement
  ) values (
    v_case, v_org_a, 'PA-4401', v_patient, v_coverage, 'TMS',
    'documentation_required', 1, 'normal', 'unknown'
  );
  insert into public.pa_document_items (
    organization_id, prior_authorization_case_id, item_code, name, status, sort_order
  ) values (
    v_org_a, v_case, 'clinical_evaluation', 'Checklist label only', 'missing', 1
  );
  select updated_at into v_before from public.prior_authorization_cases where id = v_case;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select item_code, status into v_code, v_status
  from public.pa_document_items
  where prior_authorization_case_id = v_case;
  insert into doc_proof values ('own-code', coalesce(v_code, 'null'));
  insert into doc_proof values ('own-status', coalesce(v_status, 'null'));
  reset role;

  perform set_config('request.jwt.claim.sub', v_scheduler::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_scheduler, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.pa_document_items where prior_authorization_case_id = v_case;
  insert into doc_proof values ('scheduler-count', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.pa_document_items where prior_authorization_case_id = v_case;
  insert into doc_proof values ('other-org-count', v_count::text);
  reset role;

  select updated_at into v_after from public.prior_authorization_cases where id = v_case;
  insert into doc_proof values ('unchanged', (v_before = v_after)::text);
end;
$doc$;
select label || '|' || detail from doc_proof order by label;
rollback;
`;
}
