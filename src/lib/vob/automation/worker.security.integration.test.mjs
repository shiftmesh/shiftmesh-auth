import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const DATABASE = "supabase_db_workspace";
const MIGRATION = "supabase/migrations/20261103220000_automated_eligibility_worker.sql";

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
    ["exec", "-i", DATABASE, "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q"],
    { input: sql, encoding: "utf8" },
  );
}

function cleanupLocalRoles() {
  psql(`
    drop policy if exists vob_cases_select_eligibility_definer on public.vob_cases;
    drop policy if exists vob_cases_update_eligibility_definer on public.vob_cases;
    drop policy if exists vob_checklist_items_select_eligibility_definer on public.vob_checklist_items;
    drop policy if exists vob_checklist_items_update_eligibility_definer on public.vob_checklist_items;
    drop policy if exists audit_events_insert_eligibility_definer on public.audit_events;
    drop function if exists public.apply_automated_eligibility(
      uuid, uuid, text, text, text, timestamptz, text, public.eligibility_status,
      date, date, text, text, text, text
    );
    drop view if exists public.eligibility_automation_exceptions;
    drop table if exists public.eligibility_automation_evidence;
    drop table if exists public.eligibility_automation_attempts;
    drop table if exists app_private.eligibility_worker_scopes;
    drop role if exists eligibility_worker_runtime;
    drop role if exists eligibility_worker;
    drop role if exists eligibility_worker_definer;
  `);
}

const ready = localDatabaseReady();

test(
  "local worker roles cannot bypass the automation function",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const directory = mkdtempSync(join(tmpdir(), "phase3c2-worker-"));
    const sqlPath = join(directory, "proof.sql");
    writeFileSync(sqlPath, proofSql());
    try {
      cleanupLocalRoles();
      psql(`
        create role eligibility_worker_definer nologin nobypassrls noinherit;
        create role eligibility_worker nologin nobypassrls noinherit;
        create role eligibility_worker_runtime login nobypassrls noinherit;
        grant eligibility_worker to eligibility_worker_runtime;
        grant eligibility_worker_definer to postgres;
      `);
      execFileSync("docker", ["cp", MIGRATION, `${DATABASE}:/tmp/phase3c2-worker.sql`]);
      execFileSync("docker", ["cp", sqlPath, `${DATABASE}:/tmp/phase3c2-worker-proof.sql`]);
      const output = execFileSync(
        "docker",
        [
          "exec",
          DATABASE,
          "psql",
          "-U",
          "supabase_admin",
          "-d",
          "postgres",
          "-v",
          "ON_ERROR_STOP=1",
          "-A",
          "-F",
          "|",
          "-f",
          "/tmp/phase3c2-worker-proof.sql",
        ],
        { encoding: "utf8" },
      );
      for (const expected of [
        "direct-update|passed|42501",
        "checklist-update|passed|42501",
        "scope-read|passed|42501",
        "set-definer|passed|42501",
        "worker-human-rpc|passed|42501",
        "runtime-without-role|passed|42501",
        "authenticated-apply|passed|42501",
        "anon-apply|passed|42501",
        "service-apply|passed|42501",
        "inactive-accept|passed|accepted",
        "inactive-status|passed|inactive",
        "inactive-checklist|passed|complete",
        "coverage-unchanged|passed|pending",
        "replay|passed|replay",
        "audit-once|passed|1",
        "attempt-once|passed|1",
        "audit-omits-reference|passed|true",
        "conflict|passed|23505",
        "conflict-unchanged|passed|pending",
        "cross-org|passed|42501",
        "cross-unchanged|passed|pending",
        "cross-attempts|passed|0",
        "phi-key|passed|23514",
        "closed-case|passed|P0003",
        "closed-unchanged|passed|pending",
        "closed-attempts|passed|0",
        "rollback-missing-checklist|passed|P0002",
        "rollback-case-unchanged|passed|active",
        "rollback-attempts|passed|0",
        "invalid-adapter|passed|23514",
        "human-rpc|passed|needs_review",
        "automation-case-after-human|passed|pending",
        "append-only|passed|55000",
        "worker-case-update|passed|false",
        "definer-case-update|passed|true",
        "worker-execute|passed|true",
        "runtime-execute|passed|false",
        "worker-schema|passed|false",
        "definer-schema|passed|true",
        "scheduler-evidence|passed|0",
        "operational-evidence|passed|1",
        "function-definer|passed|true",
      ]) {
        assert.match(output, new RegExp(expected.replace(/[|]/g, "\\|")));
      }
    } finally {
      cleanupLocalRoles();
      execFileSync("docker", [
        "exec",
        DATABASE,
        "rm",
        "-f",
        "/tmp/phase3c2-worker.sql",
        "/tmp/phase3c2-worker-proof.sql",
      ]);
      rmSync(directory, { recursive: true, force: true });
      const absent = psql(`
        select (
          to_regprocedure('public.apply_automated_eligibility(uuid,uuid,text,text,text,timestamptz,text,public.eligibility_status,date,date,text,text,text,text)') is null
          and to_regclass('public.eligibility_automation_attempts') is null
          and not exists (select 1 from pg_catalog.pg_roles where rolname like 'eligibility_worker%')
        )::text;
      `);
      assert.match(absent, /true/);
    }
  },
);

function proofSql() {
  return String.raw`
begin;
\i /tmp/phase3c2-worker.sql
create temp table review_results (
  check_name text primary key,
  outcome text not null,
  detail text not null
);
grant select, insert on table review_results to eligibility_worker, eligibility_worker_runtime;

create temp table fixture (
  org_a uuid,
  org_b uuid,
  case_inactive uuid,
  case_conflict uuid,
  case_human uuid,
  case_cross uuid,
  coverage_inactive uuid,
  admin_id uuid,
  scheduler_id uuid
);

insert into fixture values (
  gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
  gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
  gen_random_uuid()
);

insert into auth.users (id, email, raw_user_meta_data)
select admin_id, 'phase3c2-admin-' || admin_id || '@example.test',
       '{"display_name":"Fictional Automation Admin"}'::jsonb
from fixture
union all
select scheduler_id, 'phase3c2-scheduler-' || scheduler_id || '@example.test',
       '{"display_name":"Fictional Automation Scheduler"}'::jsonb
from fixture;

insert into public.organizations (id, name, display_name)
select org_a, 'phase3c2-sec-a', 'Phase 3C2 Security A' from fixture
union all
select org_b, 'phase3c2-sec-b', 'Phase 3C2 Security B' from fixture;

insert into public.organization_members (organization_id, profile_id, role, status)
select org_a, admin_id, 'administrator'::public.app_role, 'active'::public.member_status from fixture
union all
select org_a, scheduler_id, 'scheduler'::public.app_role, 'active'::public.member_status from fixture;

insert into public.patients (id, organization_id, patient_code, display_name, program)
select gen_random_uuid(), org_a, 'SM-9601', 'Fictional Security Patient A', 'TMS' from fixture
union all
select gen_random_uuid(), org_b, 'SM-9602', 'Fictional Security Patient B', 'TMS' from fixture;

insert into public.insurance_coverages (
  id, organization_id, patient_id, payer_name, member_id, coverage_rank, eligibility_status, effective_on
)
select f.coverage_inactive, f.org_a, p.id, 'Fictional Security Payer', 'FICTIONAL-SEC-1', 1, 'pending'::public.eligibility_status, date '2026-01-01'
from fixture f
join public.patients p on p.organization_id = f.org_a and p.patient_code = 'SM-9601';

insert into public.insurance_coverages (
  organization_id, patient_id, payer_name, member_id, coverage_rank, eligibility_status, effective_on
)
select f.org_a, p.id, 'Fictional Security Payer', 'FICTIONAL-SEC-2', 2, 'pending'::public.eligibility_status, date '2026-01-01'
from fixture f
join public.patients p on p.organization_id = f.org_a and p.patient_code = 'SM-9601';

insert into public.insurance_coverages (
  organization_id, patient_id, payer_name, member_id, coverage_rank, eligibility_status, effective_on
)
select f.org_b, p.id, 'Fictional Security Payer', 'FICTIONAL-SEC-3', 1, 'pending'::public.eligibility_status, date '2026-01-01'
from fixture f
join public.patients p on p.organization_id = f.org_b and p.patient_code = 'SM-9602';

insert into public.vob_cases (
  id, organization_id, vob_code, patient_id, coverage_id, queue_status,
  current_stage, priority, eligibility_status
)
select f.case_inactive, f.org_a, 'VOB-9601', p.id, f.coverage_inactive, 'in_progress'::public.vob_queue_status, 1, 'normal'::public.action_priority, 'pending'::public.eligibility_status
from fixture f
join public.patients p on p.organization_id = f.org_a and p.patient_code = 'SM-9601'
union all
select f.case_conflict, f.org_a, 'VOB-9602', p.id, c.id, 'in_progress'::public.vob_queue_status, 1, 'normal'::public.action_priority, 'pending'::public.eligibility_status
from fixture f
join public.patients p on p.organization_id = f.org_a and p.patient_code = 'SM-9601'
join public.insurance_coverages c on c.organization_id = f.org_a and c.member_id = 'FICTIONAL-SEC-2'
union all
select f.case_human, f.org_a, 'VOB-9603', p.id, c.id, 'in_progress'::public.vob_queue_status, 1, 'normal'::public.action_priority, 'pending'::public.eligibility_status
from fixture f
join public.patients p on p.organization_id = f.org_a and p.patient_code = 'SM-9601'
join public.insurance_coverages c on c.organization_id = f.org_a and c.coverage_rank = 2
union all
select f.case_cross, f.org_b, 'VOB-9601', p.id, c.id, 'in_progress'::public.vob_queue_status, 1, 'normal'::public.action_priority, 'pending'::public.eligibility_status
from fixture f
join public.patients p on p.organization_id = f.org_b and p.patient_code = 'SM-9602'
join public.insurance_coverages c on c.organization_id = f.org_b;

insert into public.vob_checklist_items (
  organization_id, vob_case_id, item_code, label, status, sort_order
)
select organization_id, id, 'eligibility', 'Verify eligibility', 'missing'::public.checklist_state, 1
from public.vob_cases
where vob_code in ('VOB-9601', 'VOB-9602', 'VOB-9603')
  and organization_id in (select org_a from fixture union all select org_b from fixture);

insert into app_private.eligibility_worker_scopes (worker_role, organization_id)
select 'eligibility_worker', org_a from fixture;

create function pg_temp.case_text(p_case uuid)
returns text language sql security definer set search_path = '' as $$
  select eligibility_status::text from public.vob_cases where id = p_case;
$$;
create function pg_temp.checklist_text(p_case uuid)
returns text language sql security definer set search_path = '' as $$
  select status::text from public.vob_checklist_items
  where vob_case_id = p_case and item_code = 'eligibility';
$$;
create function pg_temp.coverage_text(p_coverage uuid)
returns text language sql security definer set search_path = '' as $$
  select eligibility_status::text from public.insurance_coverages where id = p_coverage;
$$;
create function pg_temp.audit_count(p_case uuid)
returns int language sql security definer set search_path = '' as $$
  select count(*)::int from public.audit_events
  where entity_id = p_case and change_metadata->>'source' = 'eligibility_automation';
$$;
create function pg_temp.audit_has_reference(p_case uuid)
returns boolean language sql security definer set search_path = '' as $$
  select coalesce(bool_or(change_metadata::text like '%DEMO-ELIG-INACTIVE%'), false)
  from public.audit_events
  where entity_id = p_case and change_metadata->>'source' = 'eligibility_automation';
$$;
create function pg_temp.attempt_count(p_org uuid, p_key text)
returns int language sql security definer set search_path = '' as $$
  select count(*)::int from public.eligibility_automation_attempts
  where organization_id = p_org and idempotency_key = p_key;
$$;
grant execute on function pg_temp.case_text(uuid) to eligibility_worker;
grant execute on function pg_temp.checklist_text(uuid) to eligibility_worker;
grant execute on function pg_temp.coverage_text(uuid) to eligibility_worker;
grant execute on function pg_temp.audit_count(uuid) to eligibility_worker;
grant execute on function pg_temp.audit_has_reference(uuid) to eligibility_worker;
grant execute on function pg_temp.attempt_count(uuid, text) to eligibility_worker;
create function pg_temp.close_case(p_case uuid)
returns void language sql security definer set search_path = '' as $$
  update public.vob_cases
  set queue_status = 'verified'
  where id = p_case;
$$;
create function pg_temp.remove_checklist(p_case uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.vob_checklist_items where vob_case_id = p_case;
$$;
grant execute on function pg_temp.close_case(uuid) to eligibility_worker;
grant execute on function pg_temp.remove_checklist(uuid) to eligibility_worker;
create function pg_temp.capture(p_sql text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_state text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate;
  return v_state;
end;
$$;
grant execute on function pg_temp.capture(text) to eligibility_worker, eligibility_worker_runtime;

do $tests$
declare
  v_fixture fixture%rowtype;
  v_result text;
  v_state text;
  v_message text;
begin
  select * into v_fixture from fixture;

  insert into review_results
  select 'worker-case-update', 'passed',
         has_column_privilege(
           'eligibility_worker', 'public.vob_cases', 'eligibility_status', 'update'
         )::text
  where not has_column_privilege(
    'eligibility_worker', 'public.vob_cases', 'eligibility_status', 'update'
  );
  insert into review_results
  select 'definer-case-update', 'passed',
         has_column_privilege(
           'eligibility_worker_definer', 'public.vob_cases', 'eligibility_status', 'update'
         )::text
  where has_column_privilege(
    'eligibility_worker_definer', 'public.vob_cases', 'eligibility_status', 'update'
  );
  insert into review_results
  select 'worker-execute', 'passed',
         has_function_privilege(
           'eligibility_worker',
           'public.apply_automated_eligibility(uuid,uuid,text,text,text,timestamptz,text,public.eligibility_status,date,date,text,text,text,text)',
           'execute'
         )::text;
  insert into review_results
  select 'runtime-execute', 'passed',
         has_function_privilege(
           'eligibility_worker_runtime',
           'public.apply_automated_eligibility(uuid,uuid,text,text,text,timestamptz,text,public.eligibility_status,date,date,text,text,text,text)',
           'execute'
         )::text
  where not has_function_privilege(
    'eligibility_worker_runtime',
    'public.apply_automated_eligibility(uuid,uuid,text,text,text,timestamptz,text,public.eligibility_status,date,date,text,text,text,text)',
    'execute'
  );
  insert into review_results
  select 'worker-schema', 'passed',
         has_schema_privilege('eligibility_worker', 'app_private', 'usage')::text
  where not has_schema_privilege('eligibility_worker', 'app_private', 'usage');
  insert into review_results
  select 'definer-schema', 'passed',
         has_schema_privilege('eligibility_worker_definer', 'app_private', 'usage')::text
  where has_schema_privilege('eligibility_worker_definer', 'app_private', 'usage');
  insert into review_results
  select 'function-definer', 'passed', prosecdef::text
  from pg_catalog.pg_proc
  where proname = 'apply_automated_eligibility' and prosecdef;

  perform set_config('request.jwt.claim.sub', v_fixture.admin_id::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_fixture.admin_id, 'role', 'authenticated')::text,
    true
  );
  set local role authenticated;
  v_result := public.save_vob_eligibility(
    v_fixture.org_a, v_fixture.case_human, 'active', date '2026-11-01', null,
    'Active coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-001', false
  );
  reset role;
  insert into review_results values ('human-rpc', 'passed', v_result);
  insert into review_results
  select 'automation-case-after-human', 'passed', eligibility_status::text
  from public.vob_cases where id = v_fixture.case_inactive;

  begin
    set local role authenticated;
    perform public.apply_automated_eligibility(
      v_fixture.org_a, v_fixture.case_inactive, 'txn-denied', 'txn-denied', 'simulated-payer',
      timestamptz '2026-11-03 18:00:00+00', 'human_review', null, null, null,
      null, null, null, 'denied'
    );
    insert into review_results values ('authenticated-apply', 'failed', 'call was allowed');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('authenticated-apply', 'passed', v_state);
  end;
  reset role;
  begin
    set local role anon;
    perform public.apply_automated_eligibility(
      v_fixture.org_a, v_fixture.case_inactive, 'txn-denied', 'txn-denied', 'simulated-payer',
      timestamptz '2026-11-03 18:00:00+00', 'human_review', null, null, null,
      null, null, null, 'denied'
    );
    insert into review_results values ('anon-apply', 'failed', 'call was allowed');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('anon-apply', 'passed', v_state);
  end;
  reset role;
  begin
    set local role service_role;
    perform public.apply_automated_eligibility(
      v_fixture.org_a, v_fixture.case_inactive, 'txn-denied', 'txn-denied', 'simulated-payer',
      timestamptz '2026-11-03 18:00:00+00', 'human_review', null, null, null,
      null, null, null, 'denied'
    );
    insert into review_results values ('service-apply', 'failed', 'call was allowed');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('service-apply', 'passed', v_state);
  end;
  reset role;

  insert into public.eligibility_automation_attempts (
    id, organization_id, vob_case_id, idempotency_key, transaction_id, adapter,
    outcome, reason, fingerprint, received_at
  ) values (
    gen_random_uuid(), v_fixture.org_a, v_fixture.case_human, 'txn-delete-probe', 'txn-delete-probe',
    'simulated-payer', 'human_review', 'probe', 'probe', timestamptz '2026-11-03 17:00:00+00'
  );
  insert into public.eligibility_automation_evidence (
    organization_id, vob_case_id, attempt_id, payload
  )
  select v_fixture.org_a, v_fixture.case_human, id, '{"adapter":"simulated-payer"}'::jsonb
  from public.eligibility_automation_attempts
  where idempotency_key = 'txn-delete-probe';
  perform set_config('request.jwt.claim.sub', v_fixture.admin_id::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_fixture.admin_id, 'role', 'authenticated')::text,
    true
  );
  set local role authenticated;
  select count(*)::text into v_result
  from public.eligibility_automation_evidence
  where organization_id = v_fixture.org_a;
  reset role;
  insert into review_results values ('operational-evidence', 'passed', v_result);
  perform set_config('request.jwt.claim.sub', v_fixture.scheduler_id::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_fixture.scheduler_id, 'role', 'authenticated')::text,
    true
  );
  set local role authenticated;
  select count(*)::text into v_result
  from public.eligibility_automation_evidence
  where organization_id = v_fixture.org_a;
  reset role;
  insert into review_results values ('scheduler-evidence', 'passed', v_result);
  begin
    delete from public.eligibility_automation_attempts where idempotency_key = 'txn-delete-probe';
    insert into review_results values ('append-only', 'failed', 'delete was allowed');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('append-only', 'passed', v_state);
  end;

  set local session authorization eligibility_worker_runtime;
  set local role eligibility_worker;

  begin
    update public.vob_cases set eligibility_status = 'active' where id = v_fixture.case_inactive;
    insert into review_results values ('direct-update', 'failed', 'update was allowed');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('direct-update', 'passed', v_state);
  end;
  begin
    update public.vob_checklist_items set status = 'complete' where vob_case_id = v_fixture.case_inactive;
    insert into review_results values ('checklist-update', 'failed', 'update was allowed');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('checklist-update', 'passed', v_state);
  end;
  begin
    perform 1 from app_private.eligibility_worker_scopes;
    insert into review_results values ('scope-read', 'failed', 'read was allowed');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('scope-read', 'passed', v_state);
  end;
  begin
    set local role eligibility_worker_definer;
    insert into review_results values ('set-definer', 'failed', 'role change was allowed');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('set-definer', 'passed', v_state);
  end;
  begin
    perform public.save_vob_eligibility(
      v_fixture.org_a, v_fixture.case_inactive, 'active', null, null, null, null, null, false
    );
    insert into review_results values ('worker-human-rpc', 'failed', 'human rpc was allowed');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('worker-human-rpc', 'passed', v_state);
  end;

  reset role;
  begin
    perform public.apply_automated_eligibility(
      v_fixture.org_a, v_fixture.case_inactive, 'txn-norole', 'txn-norole', 'simulated-payer',
      timestamptz '2026-11-03 18:00:00+00', 'human_review', null, null, null,
      null, null, null, 'no role'
    );
    insert into review_results values ('runtime-without-role', 'failed', 'call was allowed');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('runtime-without-role', 'passed', v_state);
  end;
  set local role eligibility_worker;

  v_result := public.apply_automated_eligibility(
    v_fixture.org_a, v_fixture.case_inactive, 'txn-inactive-1', 'txn-inactive-1', 'simulated-payer',
    timestamptz '2026-11-03 18:00:00+00', 'accepted', 'inactive',
    date '2026-10-01', date '2026-10-31',
    'Inactive coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-INACTIVE',
    'Payer response was verified and complete'
  );
  insert into review_results values ('inactive-accept', 'passed', v_result);
  insert into review_results values ('inactive-status', 'passed', pg_temp.case_text(v_fixture.case_inactive));
  insert into review_results values ('inactive-checklist', 'passed', pg_temp.checklist_text(v_fixture.case_inactive));
  insert into review_results values ('coverage-unchanged', 'passed', pg_temp.coverage_text(v_fixture.coverage_inactive));
  insert into review_results values (
    'audit-omits-reference',
    'passed',
    (not pg_temp.audit_has_reference(v_fixture.case_inactive))::text
  );

  v_result := public.apply_automated_eligibility(
    v_fixture.org_a, v_fixture.case_inactive, 'txn-inactive-1', 'txn-inactive-1', 'simulated-payer',
    timestamptz '2026-11-03 18:00:00+00', 'accepted', 'inactive',
    date '2026-10-01', date '2026-10-31',
    'Inactive coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-INACTIVE',
    'Payer response was verified and complete'
  );
  insert into review_results values ('replay', 'passed', v_result);
  insert into review_results values ('audit-once', 'passed', pg_temp.audit_count(v_fixture.case_inactive)::text);
  insert into review_results values ('attempt-once', 'passed', pg_temp.attempt_count(v_fixture.org_a, 'txn-inactive-1')::text);

  insert into review_results values (
    'conflict',
    'passed',
    pg_temp.capture(format(
      'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, null, null, null, null, null, null, %L)',
      v_fixture.org_a, v_fixture.case_conflict, 'txn-inactive-1', 'txn-inactive-1',
      'simulated-payer', '2026-11-03 18:00:00+00', 'human_review', 'different case'
    ))
  );
  insert into review_results values ('conflict-unchanged', 'passed', pg_temp.case_text(v_fixture.case_conflict));
  perform pg_temp.close_case(v_fixture.case_conflict);
  insert into review_results values (
    'closed-case',
    'passed',
    pg_temp.capture(format(
      'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, %L::public.eligibility_status, date %L, null, %L, %L, %L, %L)',
      v_fixture.org_a, v_fixture.case_conflict, 'txn-closed-1', 'txn-closed-1',
      'simulated-payer', '2026-11-03 18:00:00+00', 'accepted', 'inactive', '2026-10-01',
      'Inactive coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-CLOSED',
      'closed case'
    ))
  );
  insert into review_results values ('closed-unchanged', 'passed', pg_temp.case_text(v_fixture.case_conflict));
  insert into review_results values ('closed-attempts', 'passed', pg_temp.attempt_count(v_fixture.org_a, 'txn-closed-1')::text);
  perform pg_temp.remove_checklist(v_fixture.case_human);
  insert into review_results values (
    'rollback-missing-checklist',
    'passed',
    pg_temp.capture(format(
      'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, %L::public.eligibility_status, date %L, null, %L, %L, %L, %L)',
      v_fixture.org_a, v_fixture.case_human, 'txn-rollback-1', 'txn-rollback-1',
      'simulated-payer', '2026-11-03 18:00:00+00', 'accepted', 'active', '2026-11-01',
      'Active coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-ROLLBACK',
      'missing checklist rolls back'
    ))
  );
  insert into review_results values ('rollback-case-unchanged', 'passed', pg_temp.case_text(v_fixture.case_human));
  insert into review_results values ('rollback-attempts', 'passed', pg_temp.attempt_count(v_fixture.org_a, 'txn-rollback-1')::text);
  insert into review_results values (
    'invalid-adapter',
    'passed',
    pg_temp.capture(format(
      'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, null, null, null, null, null, null, %L)',
      v_fixture.org_a, v_fixture.case_inactive, 'txn-bad-adapter', 'txn-bad-adapter',
      'real-payer', '2026-11-03 18:00:00+00', 'human_review', 'invalid adapter'
    ))
  );

  insert into review_results values (
    'cross-org',
    'passed',
    pg_temp.capture(format(
      'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, %L::public.eligibility_status, date %L, null, %L, %L, %L, %L)',
      v_fixture.org_b, v_fixture.case_cross, 'txn-cross-1', 'txn-cross-1',
      'simulated-payer', '2026-11-03 18:00:00+00', 'accepted', 'active', '2026-11-01',
      'should not store', 'Payer portal (demo)', 'SHOULD-NOT-STORE', 'cross organization'
    ))
  );
  insert into review_results values ('cross-unchanged', 'passed', pg_temp.case_text(v_fixture.case_cross));
  insert into review_results values ('cross-attempts', 'passed', pg_temp.attempt_count(v_fixture.org_b, 'txn-cross-1')::text);

  insert into review_results values (
    'phi-key',
    'passed',
    pg_temp.capture(format(
      'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, null, null, null, null, null, null, %L)',
      v_fixture.org_a, v_fixture.case_inactive, 'member@example.test', 'member@example.test',
      'simulated-payer', '2026-11-03 18:00:00+00', 'human_review', 'identifier shaped token'
    ))
  );

end;
$tests$;

select check_name, outcome, detail from review_results order by check_name;
rollback;
`;
}
