import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync(
  "supabase/migrations/20261103220000_automated_eligibility_worker.sql",
  "utf8",
);
const bodyStart = migration.indexOf("as $$");
const bodyEnd = migration.indexOf("$$;", bodyStart);
const body = migration.slice(bodyStart, bodyEnd);

test("worker migration refuses a bypass or login role and grants no organization", () => {
  assert.match(migration, /create role eligibility_worker nologin nobypassrls noinherit/);
  assert.match(migration, /rolbypassrls or rolcanlogin or rolinherit/);
  assert.match(migration, /NOLOGIN NOBYPASSRLS NOINHERIT/);
  assert.doesNotMatch(migration.replace(/--.*$/gm, ""), /insert into app_private\.eligibility_worker_scopes/);
});

test("worker function runs as the definer and accepts only the runtime login", () => {
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = ''/);
  assert.match(migration, /set row_security = on/);
  assert.match(migration, /owner to eligibility_worker_definer/);
  assert.match(body, /scope\.runtime_role = session_user::text/);
  assert.match(migration, /runtime_role text primary key/);
  assert.match(migration, /organization_id uuid not null unique/);
  assert.match(migration, /Eligibility runtime must be LOGIN, NOINHERIT, and NOBYPASSRLS/);
  assert.match(body, /Idempotency key must be an opaque transaction token/);
  assert.doesNotMatch(body, /auth\.uid\(/);
  assert.doesNotMatch(body, /request\.jwt/);
  assert.doesNotMatch(body, /set local role/);
  assert.doesNotMatch(body, /save_vob_eligibility/);
  assert.match(migration, /revoke all on function public\.save_vob_eligibility\(/);
  assert.match(migration, /from eligibility_worker;/);
  assert.match(migration, /revoke all on schema app_private from eligibility_worker;/);
});

test("worker execute is limited to the worker role", () => {
  assert.match(migration, /revoke all on function public\.apply_automated_eligibility\(/);
  assert.match(migration, /from public;/);
  assert.match(migration, /from anon;/);
  assert.match(migration, /from authenticated;/);
  assert.match(migration, /from service_role';/);
  assert.match(
    migration,
    /grant execute on function public\.apply_automated_eligibility\([\s\S]*?\) to eligibility_worker;/,
  );
});

test("accepted automation is rechecked and other outcomes do not update the case", () => {
  assert.match(body, /Only the simulated payer adapter is accepted/);
  assert.match(body, /Accepted automation requires active or inactive eligibility/);
  assert.match(body, /Accepted automation requires a source and effective date/);
  const accepted = body.indexOf("if v_outcome = 'accepted' then");
  const update = body.indexOf("update public.vob_cases");
  assert.ok(accepted > 0);
  assert.ok(update > accepted);
  assert.doesNotMatch(body, /update public\.insurance_coverages/);
  assert.doesNotMatch(body, /insert into public\.vob_cases/);
  assert.doesNotMatch(body, /queue_status =/);
  assert.doesNotMatch(body, /completed_at =/);
});

test("closed cases and cross-case locks happen before a write", () => {
  const closed = body.indexOf("Eligibility can be saved only while the verification case is open");
  const update = body.indexOf("update public.vob_cases");
  const audit = body.indexOf("insert into public.audit_events");
  assert.ok(closed > 0);
  assert.ok(update > closed);
  assert.ok(audit > update);
  assert.match(body, /organization_id = p_organization_id/);
  assert.match(body, /for update/);
  assert.match(body, /using errcode = 'P0003'/);
});

test("duplicate transactions replay before another case update", () => {
  assert.match(migration, /unique \(organization_id, idempotency_key\)/);
  assert.match(body, /on conflict \(organization_id, idempotency_key\) do nothing/);
  assert.match(body, /pg_catalog\.chr\(31\)/);
  const replay = body.indexOf("return 'replay';");
  const update = body.indexOf("update public.vob_cases");
  assert.ok(replay > 0);
  assert.ok(replay < update);
  assert.match(body, /using errcode = '23505'/);
});

test("audit metadata is allowlisted and evidence keeps the payload out of the audit insert", () => {
  const audit = body.slice(body.indexOf("insert into public.audit_events"));
  assert.match(audit, /'source', 'eligibility_automation'/);
  assert.match(audit, /'adapter', p_adapter/);
  assert.match(audit, /'outcome', v_outcome/);
  assert.match(audit, /'eligibility_status', v_audit_status/);
  assert.doesNotMatch(audit, /reference_number/);
  assert.doesNotMatch(audit, /'member_id'/);
  assert.doesNotMatch(audit, /coverage_wording/);
  assert.doesNotMatch(audit, /verification_source/);
  assert.match(body, /insert into public\.eligibility_automation_evidence/);
  assert.match(migration, /security_invoker = true/);
});

test("table writes belong to the definer and the worker cannot update cases directly", () => {
  assert.match(migration, /grant update \(/);
  assert.match(migration, /eligibility_reference_number/);
  assert.doesNotMatch(migration, /grant insert on public\.vob_cases/);
  assert.doesNotMatch(migration, /grant update on public\.insurance_coverages/);
  assert.doesNotMatch(migration, /on public\.vob_cases to eligibility_worker;/);
  assert.doesNotMatch(migration, /on public\.vob_checklist_items to eligibility_worker;/);
  const columnGrant = migration.slice(
    migration.indexOf("grant update ("),
    migration.indexOf(") on public.vob_cases to eligibility_worker_definer"),
  );
  assert.doesNotMatch(columnGrant, /queue_status/);
  assert.doesNotMatch(columnGrant, /completed_at/);
  assert.match(migration, /to authenticated\nusing \(app_private\.is_operational\(organization_id\)\)/);
  assert.match(migration, /grant eligibility_worker to eligibility_runtime_<org>/);
  assert.match(migration, /postgres must be a member of eligibility_worker_definer/);
  assert.match(migration, /grant usage, create on schema public to eligibility_worker_definer/);
  assert.match(migration, /revoke admin option for eligibility_worker_definer from postgres/);
});

test("a later migration revokes schema creation without editing the applied file", () => {
  const revoke = readFileSync(
    "supabase/migrations/20261106231500_revoke_eligibility_worker_definer_schema_create.sql",
    "utf8",
  );
  assert.match(revoke, /revoke create on schema public from eligibility_worker_definer/);
  assert.match(revoke, /revoke create on schema public from eligibility_worker/);
  assert.match(revoke, /rolname = 'eligibility_worker_definer'/);
  assert.doesNotMatch(revoke, /grant create on schema public/i);
  assert.doesNotMatch(revoke, /create role /i);
  assert.doesNotMatch(revoke, /create table /i);
  assert.match(
    migration,
    /grant usage, create on schema public to eligibility_worker_definer/,
  );
});
