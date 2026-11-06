import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { assertDisposableLocalDatabase } from "./local-db-guard.mjs";

assertDisposableLocalDatabase({
  host: "127.0.0.1",
  port: 54322,
  container: "supabase_db_workspace",
});

const DATABASE = "supabase_db_workspace";
const MIGRATION = "supabase/migrations/20261103220000_automated_eligibility_worker.sql";
const REVOKE_CREATE =
  "supabase/migrations/20261106231500_revoke_eligibility_worker_definer_schema_create.sql";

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
    drop function if exists app_private.assert_eligibility_runtime_scope();
    do $drop_worker_roles$
    begin
      if exists (
        select 1
        from pg_auth_members granted
        join pg_roles role_name on role_name.oid = granted.roleid
        join pg_roles member_name on member_name.oid = granted.member
        where role_name.rolname = 'eligibility_worker_definer'
          and member_name.rolname = 'postgres'
      ) then
        revoke eligibility_worker_definer from postgres cascade;
      end if;
      if exists (select 1 from pg_roles where rolname = 'eligibility_worker') then
        execute 'drop owned by eligibility_worker';
      end if;
      if exists (select 1 from pg_roles where rolname = 'eligibility_worker_definer') then
        execute 'drop owned by eligibility_worker_definer';
      end if;
    end;
    $drop_worker_roles$;
    drop role if exists eligibility_runtime_orga;
    drop role if exists eligibility_runtime_orgb;
    drop role if exists eligibility_runtime_extra;
    drop role if exists eligibility_worker_runtime;
    drop role if exists eligibility_worker;
    drop role if exists eligibility_worker_definer;
  `);
}

const ready = localDatabaseReady();
if (process.env.SHIFTMESH_REQUIRE_LOCAL_DB === "1" && !ready) {
  throw new Error("Disposable local database is not running");
}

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
        create role eligibility_runtime_orga login nobypassrls noinherit;
        create role eligibility_runtime_orgb login nobypassrls noinherit;
        create role eligibility_runtime_extra login nobypassrls noinherit;
        grant eligibility_worker to eligibility_runtime_orga;
        grant eligibility_worker to eligibility_runtime_orgb;
        grant eligibility_worker to eligibility_runtime_extra;
        grant eligibility_worker_definer to postgres;
      `);
      execFileSync("docker", ["cp", MIGRATION, `${DATABASE}:/tmp/phase3c2-worker.sql`]);
      execFileSync("docker", ["cp", REVOKE_CREATE, `${DATABASE}:/tmp/phase3c2-revoke-create.sql`]);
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
        "cross-evidence|passed|0",
        "orgb-accept|passed|accepted",
        "orgb-cross|passed|42501",
        "orgb-cross-attempts|passed|0",
        "orgb-cross-evidence|passed|0",
        "revoked-scope|passed|42501",
        "revoked-scope-attempts|passed|0",
        "revoked-scope-evidence|passed|0",
        "revoked-membership|passed|42501",
        "duplicate-runtime|passed|23505",
        "second-runtime-same-org|passed|23505",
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
        "definer-public-create|passed|false",
        "worker-public-create|passed|false",
        "runtime-public-create|passed|false",
        "worker-inherits-definer|passed|false",
        "runtime-inherits-definer|passed|false",
        "worker-create|passed|42501",
        "definer-create|passed|42501",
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
        "/tmp/phase3c2-revoke-create.sql",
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
\i /tmp/phase3c2-revoke-create.sql
create temp table review_results (
  check_name text primary key,
  outcome text not null,
  detail text not null
);
grant select, insert on table review_results to eligibility_worker;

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

insert into app_private.eligibility_worker_scopes (runtime_role, organization_id)
select 'eligibility_runtime_orga', org_a from fixture
union all
select 'eligibility_runtime_orgb', org_b from fixture;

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
create function pg_temp.evidence_count(p_org uuid, p_key text)
returns int language sql security definer set search_path = '' as $$
  select count(*)::int
  from public.eligibility_automation_evidence evidence
  where evidence.organization_id = p_org
    and evidence.payload->>'transaction_id' = p_key;
$$;
grant execute on function pg_temp.evidence_count(uuid, text) to eligibility_worker;
grant execute on function pg_temp.case_text(uuid) to eligibility_runtime_orga, eligibility_runtime_orgb;
grant execute on function pg_temp.checklist_text(uuid) to eligibility_runtime_orga, eligibility_runtime_orgb;
grant execute on function pg_temp.coverage_text(uuid) to eligibility_runtime_orga, eligibility_runtime_orgb;
grant execute on function pg_temp.audit_count(uuid) to eligibility_runtime_orga, eligibility_runtime_orgb;
grant execute on function pg_temp.audit_has_reference(uuid) to eligibility_runtime_orga, eligibility_runtime_orgb;
grant execute on function pg_temp.attempt_count(uuid, text) to eligibility_runtime_orga, eligibility_runtime_orgb;
grant execute on function pg_temp.evidence_count(uuid, text) to eligibility_runtime_orga, eligibility_runtime_orgb;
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
grant execute on function pg_temp.close_case(uuid) to eligibility_worker, eligibility_runtime_orga, eligibility_runtime_orgb;
grant execute on function pg_temp.remove_checklist(uuid) to eligibility_worker, eligibility_runtime_orga, eligibility_runtime_orgb;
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
grant execute on function pg_temp.capture(text) to eligibility_worker, eligibility_runtime_orga, eligibility_runtime_orgb;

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
           'eligibility_runtime_orga',
           'public.apply_automated_eligibility(uuid,uuid,text,text,text,timestamptz,text,public.eligibility_status,date,date,text,text,text,text)',
           'execute'
         )::text
  where not has_function_privilege(
    'eligibility_runtime_orga',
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
  select 'definer-public-create', 'passed',
         has_schema_privilege('eligibility_worker_definer', 'public', 'create')::text
  where not has_schema_privilege('eligibility_worker_definer', 'public', 'create');
  insert into review_results
  select 'worker-public-create', 'passed',
         has_schema_privilege('eligibility_worker', 'public', 'create')::text
  where not has_schema_privilege('eligibility_worker', 'public', 'create');
  insert into review_results
  select 'runtime-public-create', 'passed',
         has_schema_privilege('eligibility_runtime_orga', 'public', 'create')::text
  where not has_schema_privilege('eligibility_runtime_orga', 'public', 'create');
  insert into review_results
  select 'worker-inherits-definer', 'passed',
         pg_catalog.pg_has_role('eligibility_worker', 'eligibility_worker_definer', 'member')::text
  where not pg_catalog.pg_has_role('eligibility_worker', 'eligibility_worker_definer', 'member');
  insert into review_results
  select 'runtime-inherits-definer', 'passed',
         pg_catalog.pg_has_role('eligibility_runtime_orga', 'eligibility_worker_definer', 'member')::text
  where not pg_catalog.pg_has_role('eligibility_runtime_orga', 'eligibility_worker_definer', 'member');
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

end;
$tests$;

select
  org_a::text as org_a,
  org_b::text as org_b,
  case_inactive::text as case_inactive,
  case_conflict::text as case_conflict,
  case_human::text as case_human,
  case_cross::text as case_cross,
  coverage_inactive::text as coverage_inactive
from fixture \gset

savepoint definer_create_check;
set local role eligibility_worker_definer;
select pg_temp.capture('create table public.eligibility_definer_should_not_create(id integer)') as definer_create \gset
rollback to savepoint definer_create_check;

savepoint runtime_a;
set local session authorization eligibility_runtime_orga;
set local role eligibility_worker;
select pg_temp.capture('update public.vob_cases set eligibility_status = ''active''') as direct_update \gset
select pg_temp.capture('update public.vob_checklist_items set status = ''complete''') as checklist_update \gset
select pg_temp.capture('select 1 from app_private.eligibility_worker_scopes') as scope_read \gset
select pg_temp.capture('set role eligibility_worker_definer') as set_definer \gset
select pg_temp.capture('create table public.eligibility_worker_should_not_create(id integer)') as worker_create \gset
select pg_temp.capture('select public.save_vob_eligibility(null, null, ''active'', null, null, null, null, null, false)') as worker_human_rpc \gset
reset role;
select pg_temp.capture($q$select public.apply_automated_eligibility(null, null, 'txn-norole', 'txn-norole', 'simulated-payer', timestamptz '2026-11-03 18:00:00+00', 'human_review', null, null, null, null, null, null, 'no role')$q$) as runtime_without_role \gset
set local role eligibility_worker;
select public.apply_automated_eligibility(
  :'org_a'::uuid, :'case_inactive'::uuid, 'txn-inactive-1', 'txn-inactive-1', 'simulated-payer',
  timestamptz '2026-11-03 18:00:00+00', 'accepted', 'inactive',
  date '2026-10-01', date '2026-10-31',
  'Inactive coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-INACTIVE',
  'Payer response was verified and complete'
) as inactive_accept \gset
select pg_temp.case_text(:'case_inactive'::uuid) as inactive_status \gset
select pg_temp.checklist_text(:'case_inactive'::uuid) as inactive_checklist \gset
select pg_temp.coverage_text(:'coverage_inactive'::uuid) as coverage_unchanged \gset
select (not pg_temp.audit_has_reference(:'case_inactive'::uuid))::text as audit_omits_reference \gset
select public.apply_automated_eligibility(
  :'org_a'::uuid, :'case_inactive'::uuid, 'txn-inactive-1', 'txn-inactive-1', 'simulated-payer',
  timestamptz '2026-11-03 18:00:00+00', 'accepted', 'inactive',
  date '2026-10-01', date '2026-10-31',
  'Inactive coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-INACTIVE',
  'Payer response was verified and complete'
) as replay \gset
select pg_temp.audit_count(:'case_inactive'::uuid)::text as audit_once \gset
select pg_temp.attempt_count(:'org_a'::uuid, 'txn-inactive-1')::text as attempt_once \gset
select pg_temp.capture(format(
  'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, null, null, null, null, null, null, %L)',
  :'org_a'::uuid, :'case_conflict'::uuid, 'txn-inactive-1', 'txn-inactive-1',
  'simulated-payer', '2026-11-03 18:00:00+00', 'human_review', 'different case'
)) as conflict \gset
select pg_temp.case_text(:'case_conflict'::uuid) as conflict_unchanged \gset
select pg_temp.close_case(:'case_conflict'::uuid);
select pg_temp.capture(format(
  'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, %L::public.eligibility_status, date %L, null, %L, %L, %L, %L)',
  :'org_a'::uuid, :'case_conflict'::uuid, 'txn-closed-1', 'txn-closed-1',
  'simulated-payer', '2026-11-03 18:00:00+00', 'accepted', 'inactive', '2026-10-01',
  'Inactive coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-CLOSED', 'closed case'
)) as closed_case \gset
select pg_temp.case_text(:'case_conflict'::uuid) as closed_unchanged \gset
select pg_temp.attempt_count(:'org_a'::uuid, 'txn-closed-1')::text as closed_attempts \gset
select pg_temp.remove_checklist(:'case_human'::uuid);
select pg_temp.capture(format(
  'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, %L::public.eligibility_status, date %L, null, %L, %L, %L, %L)',
  :'org_a'::uuid, :'case_human'::uuid, 'txn-rollback-1', 'txn-rollback-1',
  'simulated-payer', '2026-11-03 18:00:00+00', 'accepted', 'active', '2026-11-01',
  'Active coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-ROLLBACK',
  'missing checklist rolls back'
)) as rollback_missing_checklist \gset
select pg_temp.case_text(:'case_human'::uuid) as rollback_case_unchanged \gset
select pg_temp.attempt_count(:'org_a'::uuid, 'txn-rollback-1')::text as rollback_attempts \gset
select pg_temp.capture(format(
  'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, null, null, null, null, null, null, %L)',
  :'org_a'::uuid, :'case_inactive'::uuid, 'txn-bad-adapter', 'txn-bad-adapter',
  'real-payer', '2026-11-03 18:00:00+00', 'human_review', 'invalid adapter'
)) as invalid_adapter \gset
select pg_temp.capture(format(
  'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, %L::public.eligibility_status, date %L, null, %L, %L, %L, %L)',
  :'org_b'::uuid, :'case_cross'::uuid, 'txn-cross-1', 'txn-cross-1',
  'simulated-payer', '2026-11-03 18:00:00+00', 'accepted', 'active', '2026-11-01',
  'should not store', 'Payer portal (demo)', 'SHOULD-NOT-STORE', 'cross organization'
)) as cross_org \gset
select pg_temp.case_text(:'case_cross'::uuid) as cross_unchanged \gset
select pg_temp.attempt_count(:'org_b'::uuid, 'txn-cross-1')::text as cross_attempts \gset
select pg_temp.evidence_count(:'org_b'::uuid, 'txn-cross-1')::text as cross_evidence \gset
select pg_temp.capture(format(
  'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, null, null, null, null, null, null, %L)',
  :'org_a'::uuid, :'case_inactive'::uuid, 'member@example.test', 'member@example.test',
  'simulated-payer', '2026-11-03 18:00:00+00', 'human_review', 'identifier shaped token'
)) as phi_key \gset
rollback to savepoint runtime_a;

savepoint runtime_b;
set local session authorization eligibility_runtime_orgb;
set local role eligibility_worker;
select public.apply_automated_eligibility(
  :'org_b'::uuid, :'case_cross'::uuid, 'txn-orgb-1', 'txn-orgb-1', 'simulated-payer',
  timestamptz '2026-11-03 18:00:00+00', 'accepted', 'active',
  date '2026-11-01', null,
  'Active coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-ORGB',
  'Organization B verified response'
) as orgb_accept \gset
select pg_temp.capture(format(
  'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, %L::public.eligibility_status, date %L, null, %L, %L, %L, %L)',
  :'org_a'::uuid, :'case_inactive'::uuid, 'txn-orgb-cross', 'txn-orgb-cross',
  'simulated-payer', '2026-11-03 18:00:00+00', 'accepted', 'active', '2026-11-01',
  'should not store', 'Payer portal (demo)', 'SHOULD-NOT-STORE', 'organization B crossing'
)) as orgb_cross \gset
select pg_temp.attempt_count(:'org_a'::uuid, 'txn-orgb-cross')::text as orgb_cross_attempts \gset
select pg_temp.evidence_count(:'org_a'::uuid, 'txn-orgb-cross')::text as orgb_cross_evidence \gset
rollback to savepoint runtime_b;

insert into review_results values
  ('direct-update', 'passed', :'direct_update'),
  ('checklist-update', 'passed', :'checklist_update'),
  ('scope-read', 'passed', :'scope_read'),
  ('set-definer', 'passed', :'set_definer'),
  ('worker-create', 'passed', :'worker_create'),
  ('definer-create', 'passed', :'definer_create'),
  ('worker-human-rpc', 'passed', :'worker_human_rpc'),
  ('runtime-without-role', 'passed', :'runtime_without_role'),
  ('inactive-accept', 'passed', :'inactive_accept'),
  ('inactive-status', 'passed', :'inactive_status'),
  ('inactive-checklist', 'passed', :'inactive_checklist'),
  ('coverage-unchanged', 'passed', :'coverage_unchanged'),
  ('audit-omits-reference', 'passed', :'audit_omits_reference'),
  ('replay', 'passed', :'replay'),
  ('audit-once', 'passed', :'audit_once'),
  ('attempt-once', 'passed', :'attempt_once'),
  ('conflict', 'passed', :'conflict'),
  ('conflict-unchanged', 'passed', :'conflict_unchanged'),
  ('closed-case', 'passed', :'closed_case'),
  ('closed-unchanged', 'passed', :'closed_unchanged'),
  ('closed-attempts', 'passed', :'closed_attempts'),
  ('rollback-missing-checklist', 'passed', :'rollback_missing_checklist'),
  ('rollback-case-unchanged', 'passed', :'rollback_case_unchanged'),
  ('rollback-attempts', 'passed', :'rollback_attempts'),
  ('invalid-adapter', 'passed', :'invalid_adapter'),
  ('cross-org', 'passed', :'cross_org'),
  ('cross-unchanged', 'passed', :'cross_unchanged'),
  ('cross-attempts', 'passed', :'cross_attempts'),
  ('cross-evidence', 'passed', :'cross_evidence'),
  ('phi-key', 'passed', :'phi_key'),
  ('orgb-accept', 'passed', :'orgb_accept'),
  ('orgb-cross', 'passed', :'orgb_cross'),
  ('orgb-cross-attempts', 'passed', :'orgb_cross_attempts'),
  ('orgb-cross-evidence', 'passed', :'orgb_cross_evidence');

do $uniqueness$
declare
  v_state text;
  v_org_a uuid;
  v_org_b uuid;
begin
  select org_a, org_b into v_org_a, v_org_b from fixture;
  begin
    insert into app_private.eligibility_worker_scopes (runtime_role, organization_id)
    values ('eligibility_runtime_orga', v_org_b);
    insert into review_results values ('duplicate-runtime', 'failed', 'second organization was accepted');
  exception when unique_violation then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('duplicate-runtime', 'passed', v_state);
  end;
  begin
    insert into app_private.eligibility_worker_scopes (runtime_role, organization_id)
    values ('eligibility_runtime_extra', v_org_a);
    insert into review_results values ('second-runtime-same-org', 'failed', 'second runtime was accepted');
  exception when unique_violation then
    get stacked diagnostics v_state = returned_sqlstate;
    insert into review_results values ('second-runtime-same-org', 'passed', v_state);
  end;
end;
$uniqueness$;

delete from app_private.eligibility_worker_scopes where runtime_role = 'eligibility_runtime_orga';
savepoint revoked_scope;
set local session authorization eligibility_runtime_orga;
set local role eligibility_worker;
select pg_temp.capture(format(
  'select public.apply_automated_eligibility(%L::uuid, %L::uuid, %L, %L, %L, timestamptz %L, %L, %L::public.eligibility_status, date %L, null, %L, %L, %L, %L)',
  :'org_a'::uuid, :'case_inactive'::uuid, 'txn-revoked-scope', 'txn-revoked-scope',
  'simulated-payer', '2026-11-03 18:00:00+00', 'accepted', 'inactive', '2026-10-01',
  'Inactive coverage confirmed - demo', 'Payer portal (demo)', 'DEMO-ELIG-REVOKED',
  'revoked scope'
)) as revoked_scope \gset
select pg_temp.attempt_count(:'org_a'::uuid, 'txn-revoked-scope')::text as revoked_scope_attempts \gset
select pg_temp.evidence_count(:'org_a'::uuid, 'txn-revoked-scope')::text as revoked_scope_evidence \gset
rollback to savepoint revoked_scope;
insert into review_results values
  ('revoked-scope', 'passed', :'revoked_scope'),
  ('revoked-scope-attempts', 'passed', :'revoked_scope_attempts'),
  ('revoked-scope-evidence', 'passed', :'revoked_scope_evidence');

revoke eligibility_worker from eligibility_runtime_orgb;
savepoint revoked_membership;
set local session authorization eligibility_runtime_orgb;
select pg_temp.capture('set role eligibility_worker') as revoked_membership \gset
rollback to savepoint revoked_membership;
insert into review_results values ('revoked-membership', 'passed', :'revoked_membership');


select check_name, outcome, detail from review_results order by check_name;
rollback;
`;
}
