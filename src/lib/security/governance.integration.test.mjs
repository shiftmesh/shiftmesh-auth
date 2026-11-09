import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

const DATABASE = "supabase_db_workspace";
const RETENTION_FN = "public.record_security_retention_policy(uuid,integer,date)";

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
  "security governance stays administrator-scoped and does not delete audit rows",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const proof = rows(psql(proofSql()));
    const expected = {
      "anon-execute": "false",
      "service-execute": "false",
      "auth-execute": "true",
      "anon-table": "false",
      "sensitive-columns": "0",
      "retention": "recorded|false|false",
      "retention-rows": "1",
      "retention-events": "2",
      "direct-insert": "denied",
      "direct-update": "denied",
      "direct-event": "denied",
      "forged-direct": "denied",
      "direct-unchanged": "true",
      "rolled-back-policy": "0",
      "rolled-back-events": "true",
      "owner-direct-events": "1",
      "audit-unchanged": "true",
      "trigger-enabled": "true",
      "manager": "denied",
      "scheduler": "denied",
      forged: "denied",
      "forged-rows": "0",
      "missing-org": "denied",
      "missing-jwt": "denied",
      "other-visible": "0",
      "manager-visible": "0",
      "bad-owner": "rejected",
      "owner-assigned": "assigned",
      "baa-rows": "1",
      "event-update": "denied",
      "event-delete": "denied",
      "admin-event-delete": "denied",
      maintenance: "authorized|false|false",
      "maintenance-events": "1",
      "maintenance-trigger": "true",
      "rollback-after": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(proof.get(label), detail, label);
    }
    assert.notEqual(proof.get("worker-execute"), "true");
  },
);

function proofSql() {
  return `
begin;
create temp table security_proof (
  label text primary key,
  detail text not null
);
grant all on table security_proof to authenticated;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_manager uuid := gen_random_uuid();
  v_scheduler uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_admin_member uuid;
  v_scheduler_member uuid;
  v_outcome text;
  v_deleted boolean;
  v_disabled boolean;
  v_count integer;
  v_before integer;
  v_after integer;
  v_mark integer;
  v_text text;
  v_worker boolean;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_admin, 'sec-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Security Admin"}'::jsonb),
    (v_manager, 'sec-manager-' || v_manager || '@example.test', '{"display_name":"Fictional Security Manager"}'::jsonb),
    (v_scheduler, 'sec-scheduler-' || v_scheduler || '@example.test', '{"display_name":"Fictional Security Scheduler"}'::jsonb),
    (v_other, 'sec-other-' || v_other || '@example.test', '{"display_name":"Fictional Security Other"}'::jsonb);
  insert into public.organizations (id, name, display_name)
  values
    (v_org_a, 'sec-a-' || left(v_org_a::text, 8), 'Security A'),
    (v_org_b, 'sec-b-' || left(v_org_b::text, 8), 'Security B');
  insert into public.organization_members (organization_id, profile_id, role, status)
  values
    (v_org_a, v_admin, 'administrator', 'active'),
    (v_org_a, v_manager, 'manager', 'active'),
    (v_org_a, v_scheduler, 'scheduler', 'active'),
    (v_org_b, v_other, 'administrator', 'active');
  select id into v_admin_member from public.organization_members
  where organization_id = v_org_a and profile_id = v_admin;
  select id into v_scheduler_member from public.organization_members
  where organization_id = v_org_a and profile_id = v_scheduler;

  insert into security_proof values ('anon-execute', has_function_privilege('anon', '${RETENTION_FN}', 'execute')::text);
  insert into security_proof values ('service-execute', has_function_privilege('service_role', '${RETENTION_FN}', 'execute')::text);
  insert into security_proof values ('auth-execute', has_function_privilege('authenticated', '${RETENTION_FN}', 'execute')::text);
  insert into security_proof values ('anon-table', has_table_privilege('anon', 'public.security_governance_events', 'select')::text);
  select exists (select 1 from pg_roles where rolname = 'eligibility_worker') into v_worker;
  if v_worker then
    insert into security_proof values (
      'worker-execute',
      has_function_privilege('eligibility_worker', '${RETENTION_FN}', 'execute')::text
    );
  else
    insert into security_proof values ('worker-execute', 'absent');
  end if;
  select count(*) into v_count
  from information_schema.columns
  where table_schema = 'public'
    and table_name in (
      'security_retention_policies',
      'security_incident_assignments',
      'security_control_attestations',
      'security_governance_events'
    )
    and column_name in (
      'payload', 'token', 'secret', 'password', 'narrative', 'email', 'member_id', 'notes', 'patient_name'
    );
  insert into security_proof values ('sensitive-columns', v_count::text);
  select count(*) into v_before from public.payer_operation_audit;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select result_outcome, deletion_executed, trigger_disabled
    into v_outcome, v_deleted, v_disabled
  from public.record_security_retention_policy(v_org_a, 3217, current_date);
  insert into security_proof values ('retention', v_outcome || '|' || v_deleted::text || '|' || v_disabled::text);
  perform * from public.record_security_retention_policy(v_org_a, 3217, current_date);
  select count(*) into v_count from public.security_retention_policies where organization_id = v_org_a;
  insert into security_proof values ('retention-rows', v_count::text);
  select count(*) into v_count
  from public.security_governance_events
  where organization_id = v_org_a and event_kind = 'retention_decision';
  insert into security_proof values ('retention-events', v_count::text);
  begin
    insert into public.security_retention_policies (
      organization_id, retention_days, decided_on, actor_member_id
    ) values (v_org_a, 1111, current_date, v_admin_member);
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into security_proof values ('direct-insert', v_text);
  begin
    update public.security_retention_policies
    set retention_days = 1111
    where organization_id = v_org_a;
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into security_proof values ('direct-update', v_text);
  begin
    insert into public.security_governance_events (
      organization_id, event_kind, actor_member_id, detail_code
    ) values (v_org_a, 'retention_decision', v_admin_member, 'retention_recorded');
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into security_proof values ('direct-event', v_text);
  begin
    insert into public.security_retention_policies (
      organization_id, retention_days, decided_on, actor_member_id
    ) values (v_org_b, 1111, current_date, v_admin_member);
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into security_proof values ('forged-direct', v_text);
  select count(*) into v_count
  from public.security_retention_policies
  where organization_id in (v_org_a, v_org_b) and retention_days = 3217;
  insert into security_proof values ('direct-unchanged', (v_count = 1)::text);
  select count(*) into v_mark
  from public.security_governance_events
  where organization_id = v_org_a;
  begin
    perform * from public.record_security_retention_policy(v_org_a, 2222, current_date);
    raise exception 'force rollback' using errcode = 'P0001';
  exception
    when raise_exception then
      null;
  end;
  select count(*) into v_count from public.security_retention_policies where retention_days = 2222;
  insert into security_proof values ('rolled-back-policy', v_count::text);
  select count(*) into v_count
  from public.security_governance_events
  where organization_id = v_org_a;
  insert into security_proof values ('rolled-back-events', (v_count = v_mark)::text);
  select count(*) into v_after from public.payer_operation_audit;
  insert into security_proof values ('audit-unchanged', (v_before = v_after)::text);
  select (tgenabled = 'O')::text into v_text
  from pg_trigger
  where tgname = 'payer_operation_audit_append_only';
  insert into security_proof values ('trigger-enabled', v_text);

  begin
    perform * from public.assign_security_incident_owner(v_org_a, v_scheduler_member, current_date);
    v_text := 'accepted';
  exception
    when invalid_parameter_value then
      v_text := 'rejected';
  end;
  insert into security_proof values ('bad-owner', v_text);
  select result_outcome into v_outcome
  from public.assign_security_incident_owner(v_org_a, v_admin_member, current_date);
  insert into security_proof values ('owner-assigned', v_outcome);
  perform * from public.attest_security_control(v_org_a, 'business_associate_agreement', current_date, null);
  perform * from public.attest_security_control(v_org_a, 'business_associate_agreement', current_date, null);
  select count(*) into v_count
  from public.security_control_attestations
  where organization_id = v_org_a and control_key = 'business_associate_agreement';
  insert into security_proof values ('baa-rows', v_count::text);

  begin
    delete from public.security_governance_events where organization_id = v_org_a;
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into security_proof values ('admin-event-delete', v_text);
  select result_outcome, deletion_executed, trigger_disabled
    into v_outcome, v_deleted, v_disabled
  from public.authorize_security_audit_maintenance(v_org_a);
  insert into security_proof values ('maintenance', v_outcome || '|' || v_deleted::text || '|' || v_disabled::text);
  select count(*) into v_count
  from public.security_governance_events
  where organization_id = v_org_a and event_kind = 'maintenance_authorization';
  insert into security_proof values ('maintenance-events', v_count::text);
  reset role;
  select count(*) into v_mark from public.security_governance_events where organization_id = v_org_a;
  update public.security_retention_policies
  set retention_days = 3333
  where organization_id = v_org_a;
  select count(*) into v_count from public.security_governance_events where organization_id = v_org_a;
  insert into security_proof values ('owner-direct-events', (v_count - v_mark)::text);

  select (tgenabled = 'O')::text into v_text
  from pg_trigger
  where tgname = 'payer_operation_audit_append_only';
  insert into security_proof values ('maintenance-trigger', v_text);
  begin
    update public.security_governance_events set detail_code = 'rewritten' where organization_id = v_org_a;
    v_text := 'allowed';
  exception
    when object_not_in_prerequisite_state then
      v_text := 'denied';
  end;
  insert into security_proof values ('event-update', v_text);
  begin
    delete from public.security_governance_events where organization_id = v_org_a;
    v_text := 'allowed';
  exception
    when object_not_in_prerequisite_state then
      v_text := 'denied';
  end;
  insert into security_proof values ('event-delete', v_text);

  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_manager, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform * from public.record_security_retention_policy(v_org_a, 30, current_date);
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into security_proof values ('manager', v_text);
  select count(*) into v_count from public.security_retention_policies;
  insert into security_proof values ('manager-visible', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_scheduler::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_scheduler, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform * from public.record_security_retention_policy(v_org_a, 30, current_date);
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into security_proof values ('scheduler', v_text);
  reset role;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform * from public.record_security_retention_policy(v_org_b, 30, current_date);
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into security_proof values ('forged', v_text);
  begin
    perform * from public.record_security_retention_policy(null, 30, current_date);
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into security_proof values ('missing-org', v_text);
  reset role;
  select count(*) into v_count from public.security_retention_policies where organization_id = v_org_b;
  insert into security_proof values ('forged-rows', v_count::text);

  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.security_retention_policies;
  insert into security_proof values ('other-visible', v_count::text);
  reset role;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  set local role authenticated;
  begin
    perform * from public.record_security_retention_policy(v_org_a, 30, current_date);
    v_text := 'allowed';
  exception
    when insufficient_privilege then
      v_text := 'denied';
  end;
  insert into security_proof values ('missing-jwt', v_text);
  reset role;
end;
$proof$;
select label || '|' || detail from security_proof;
rollback;
select 'rollback-after|' || count(*)::text
from public.security_retention_policies
where retention_days = 3217;
`;
}
