import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const DATABASE = "supabase_db_workspace";
const MIGRATION = "supabase/migrations/20261103140000_save_vob_eligibility.sql";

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

const ready = localDatabaseReady();

test(
  "eligibility RPC stores the fictional draft values and rolls them back",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const directory = mkdtempSync(join(tmpdir(), "phase3c-eligibility-"));
    const sqlPath = join(directory, "proof.sql");
    writeFileSync(sqlPath, proofSql());
    try {
      execFileSync("docker", ["cp", MIGRATION, `${DATABASE}:/tmp/phase3c-eligibility-fn.sql`], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      execFileSync("docker", ["cp", sqlPath, `${DATABASE}:/tmp/phase3c-eligibility-proof.sql`], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      const output = execFileSync(
        "docker",
        [
          "exec",
          DATABASE,
          "psql",
          "-U",
          "postgres",
          "-d",
          "postgres",
          "-v",
          "ON_ERROR_STOP=1",
          "-A",
          "-F",
          "|",
          "-f",
          "/tmp/phase3c-eligibility-proof.sql",
        ],
        { encoding: "utf8" },
      );
      assert.match(output, /draft-values\|passed/);
      assert.match(output, /blank-draft\|passed/);
      assert.equal(labeledValue(output, "function_after_rollback"), labeledValue(output, "function_before"));
      assert.equal(labeledValue(output, "review_orgs_after_rollback"), "0");
      execFileSync(
        "docker",
        ["exec", DATABASE, "rm", "-f", "/tmp/phase3c-eligibility-fn.sql", "/tmp/phase3c-eligibility-proof.sql"],
        { stdio: "ignore" },
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

function labeledValue(output, label) {
  const match = output.match(new RegExp(`${label}\\n([^\\n]+)`));
  assert.ok(match, `${label} missing from local database output`);
  return match[1];
}

function proofSql() {
  return String.raw`
select coalesce(
  to_regprocedure('public.save_vob_eligibility(uuid,uuid,public.eligibility_status,date,date,text,text,text,boolean)')::text,
  'absent'
) as function_before;
begin;
\i /tmp/phase3c-eligibility-fn.sql
create temp table review_results (
  check_name text primary key,
  outcome text not null,
  detail text not null
);
grant all on table review_results to authenticated;

do $tests$
declare
  v_admin uuid := gen_random_uuid();
  v_org uuid := gen_random_uuid();
  v_patient uuid := gen_random_uuid();
  v_coverage uuid := gen_random_uuid();
  v_populated uuid := gen_random_uuid();
  v_blank uuid := gen_random_uuid();
  v_result text;
  v_status text;
  v_effective date;
  v_source text;
  v_wording text;
  v_reference text;
  v_checklist text;
  v_coverage_status text;
  v_cases integer;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (
    v_admin,
    'phase3c-auto-' || v_admin || '@example.test',
    '{"display_name":"Fictional Automation Admin"}'::jsonb
  );
  insert into public.organizations (id, name, display_name)
  values (v_org, 'phase3c-auto', 'Phase 3C Automation Test');
  insert into public.organization_members (organization_id, profile_id, role, status)
  values (v_org, v_admin, 'administrator', 'active');
  insert into public.patients (id, organization_id, patient_code, display_name, program)
  values (v_patient, v_org, 'SM-9401', 'Fictional Automation Patient', 'TMS');
  insert into public.insurance_coverages (
    id, organization_id, patient_id, payer_name, member_id, coverage_rank,
    eligibility_status, effective_on
  ) values (
    v_coverage, v_org, v_patient, 'Fictional Automation Payer', 'FICTIONAL-AUTO-1',
    1, 'pending', date '2026-01-01'
  );
  insert into public.vob_cases (
    id, organization_id, vob_code, patient_id, coverage_id, queue_status,
    current_stage, priority, eligibility_status
  ) values
    (v_populated, v_org, 'VOB-9401', v_patient, v_coverage, 'in_progress', 1, 'normal', 'pending'),
    (v_blank, v_org, 'VOB-9402', v_patient, v_coverage, 'in_progress', 1, 'normal', 'active');
  insert into public.vob_checklist_items (
    organization_id, vob_case_id, item_code, label, status, sort_order
  ) values
    (v_org, v_populated, 'eligibility', 'Verify eligibility', 'missing', 1),
    (v_org, v_blank, 'eligibility', 'Verify eligibility', 'missing', 1);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_result := public.save_vob_eligibility(
    v_org, v_populated, 'active', date '2026-11-01', null,
    'Active coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-001', false
  );
  reset role;

  select eligibility_status::text, eligibility_effective_on, verification_source,
         coverage_status_text, eligibility_reference_number
    into v_status, v_effective, v_source, v_wording, v_reference
  from public.vob_cases where id = v_populated;
  select status::text into v_checklist
  from public.vob_checklist_items
  where vob_case_id = v_populated and item_code = 'eligibility';
  select eligibility_status::text into v_coverage_status
  from public.insurance_coverages where id = v_coverage;
  select count(*) into v_cases from public.vob_cases where organization_id = v_org;

  if v_result = 'needs_review'
     and v_status = 'active'
     and v_effective = date '2026-11-01'
     and v_source = 'Payer portal (demo)'
     and v_wording = 'Active coverage confirmed - demo'
     and v_reference = 'DEMO-ELIG-001'
     and v_checklist = 'needs_review'
     and v_coverage_status = 'pending'
     and v_cases = 2 then
    insert into review_results values ('draft-values', 'passed', 'fictional draft stored without changing coverage');
  else
    insert into review_results values ('draft-values', 'failed', coalesce(v_result, 'null'));
  end if;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_result := public.save_vob_eligibility(
    v_org, v_blank, 'active', null, null, ' ', '', '   ', false
  );
  reset role;
  select eligibility_effective_on, verification_source, coverage_status_text, eligibility_reference_number
    into v_effective, v_source, v_wording, v_reference
  from public.vob_cases where id = v_blank;
  if v_result = 'needs_review'
     and v_effective is null
     and v_source is null
     and v_wording is null
     and v_reference is null then
    insert into review_results values ('blank-draft', 'passed', 'blank draft fields stored as null');
  else
    insert into review_results values ('blank-draft', 'failed', coalesce(v_result, 'null'));
  end if;
end;
$tests$;

select check_name, outcome, detail from review_results order by check_name;
rollback;
select coalesce(
  to_regprocedure('public.save_vob_eligibility(uuid,uuid,public.eligibility_status,date,date,text,text,text,boolean)')::text,
  'absent'
) as function_after_rollback;
select count(*) as review_orgs_after_rollback
from public.organizations
where name = 'phase3c-auto';
`;
}
