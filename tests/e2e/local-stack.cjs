const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const {
  E2E_EMAIL,
  E2E_ORG_NAME,
  E2E_PASSWORD,
  E2E_PATIENT_CODE,
  E2E_PATIENT_NAME,
  E2E_PAYER,
} = require("./constants.cjs");

const DATABASE = "supabase_db_workspace";
const LOCAL_URL = "https://127.0.0.1:8443";

function assertLocalSupabase(url) {
  if (url !== LOCAL_URL) {
    throw new Error("E2E refuses to use any Supabase URL except the local https proxy");
  }
}

function psql(sql) {
  return execFileSync(
    "docker",
    ["exec", "-i", DATABASE, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-tAc", sql],
    { encoding: "utf8" },
  ).trim();
}

function psqlFile(path) {
  const target = `/tmp/${path.split("/").pop()}`;
  execFileSync("docker", ["cp", path, `${DATABASE}:${target}`], { stdio: "ignore" });
  execFileSync(
    "docker",
    ["exec", DATABASE, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-f", target],
    { stdio: "ignore" },
  );
}

function ensureLocalFunctions() {
  const present = psql(
    "select (to_regprocedure('public.start_vob_verification(uuid,uuid)') is not null and to_regprocedure('public.save_vob_eligibility(uuid,uuid,public.eligibility_status,date,date,text,text,text,boolean)') is not null)::text",
  );
  if (present === "true") {
    return;
  }
  psqlFile("supabase/migrations/20261014031000_start_vob_verification.sql");
  psqlFile("supabase/migrations/20261103140000_save_vob_eligibility.sql");
}

function cleanupLocalFixture() {
  // Local fixture cleanup only. Append-only triggers block ordinary deletes.
  // They are disabled for this disposable organization and enabled again
  // before the function returns. Hosted data is not touched.
  psql(`
    do $$
    declare
      v_org uuid;
      v_user uuid;
    begin
      alter table public.audit_events disable trigger audit_events_append_only;
      alter table public.vob_verification_evidence disable trigger vob_verification_evidence_append_only;
      select id into v_user from auth.users where email = '${E2E_EMAIL}';
      select id into v_org from public.organizations where name = '${E2E_ORG_NAME}';
      if v_org is not null then
        if to_regclass('public.eligibility_automation_evidence') is not null then
          alter table public.eligibility_automation_evidence disable trigger eligibility_automation_evidence_append_only;
          alter table public.eligibility_automation_attempts disable trigger eligibility_automation_attempts_append_only;
          delete from public.eligibility_automation_evidence where organization_id = v_org;
          delete from public.eligibility_automation_attempts where organization_id = v_org;
          alter table public.eligibility_automation_attempts enable trigger eligibility_automation_attempts_append_only;
          alter table public.eligibility_automation_evidence enable trigger eligibility_automation_evidence_append_only;
        end if;
        delete from public.audit_events where organization_id = v_org;
        delete from public.vob_checklist_items where organization_id = v_org;
        delete from public.vob_verification_evidence where organization_id = v_org;
        delete from public.vob_cases where organization_id = v_org;
        delete from public.insurance_coverages where organization_id = v_org;
        delete from public.patients where organization_id = v_org;
        delete from public.notification_preferences where organization_id = v_org;
        delete from public.organization_members where organization_id = v_org;
        delete from public.organization_settings where organization_id = v_org;
        delete from public.organization_counters where organization_id = v_org;
        delete from public.organizations where id = v_org;
      end if;
      if v_user is not null then
        delete from public.profiles where id = v_user;
        delete from auth.identities where user_id = v_user;
        delete from auth.sessions where user_id = v_user;
        delete from auth.users where id = v_user;
      end if;
      alter table public.vob_verification_evidence enable trigger vob_verification_evidence_append_only;
      alter table public.audit_events enable trigger audit_events_append_only;
    exception when others then
      alter table public.vob_verification_evidence enable trigger vob_verification_evidence_append_only;
      alter table public.audit_events enable trigger audit_events_append_only;
      raise;
    end $$;
  `);
}

async function seedLocalFixture(publishableKey) {
  assertLocalSupabase(process.env.E2E_SUPABASE_URL ?? "");
  ensureLocalFunctions();
  cleanupLocalFixture();
  const response = await fetch(`${LOCAL_URL}/auth/v1/signup`, {
    method: "POST",
    headers: {
      apikey: publishableKey,
      authorization: `Bearer ${publishableKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ email: E2E_EMAIL, password: E2E_PASSWORD }),
  });
  if (!response.ok) {
    throw new Error(`Local signup failed with status ${response.status}`);
  }
  const created = await response.json();
  const userId = created.user?.id ?? created.id;
  if (!userId) {
    throw new Error("Local signup did not return a user id");
  }
  psql(`
    insert into public.organizations (name, display_name)
    values ('${E2E_ORG_NAME}', 'Phase 3C E2E');
    insert into public.organization_members (organization_id, profile_id, role, status)
    select id, '${userId}', 'administrator', 'active'
    from public.organizations where name = '${E2E_ORG_NAME}';
    insert into public.patients (organization_id, patient_code, display_name, program)
    select id, '${E2E_PATIENT_CODE}', '${E2E_PATIENT_NAME}', 'TMS'
    from public.organizations where name = '${E2E_ORG_NAME}';
    insert into public.insurance_coverages (
      organization_id, patient_id, payer_name, member_id, coverage_rank, eligibility_status, effective_on
    )
    select p.organization_id, p.id, '${E2E_PAYER}', 'FICTIONAL-E2E-1', 1, 'pending', date '2026-01-01'
    from public.patients p
    join public.organizations o on o.id = p.organization_id
    where o.name = '${E2E_ORG_NAME}' and p.patient_code = '${E2E_PATIENT_CODE}';
  `);
}

function readLocalCaseState() {
  const row = psql(`
    select v.vob_code || '|' || v.queue_status::text || '|' || v.eligibility_status::text || '|' ||
           coalesce(v.eligibility_effective_on::text, 'null') || '|' ||
           coalesce(v.verification_source, 'null') || '|' ||
           coalesce(v.coverage_status_text, 'null') || '|' ||
           coalesce(v.eligibility_reference_number, 'null') || '|' ||
           c.eligibility_status::text || '|' ||
           (select count(*) from public.vob_cases other
             where other.organization_id = v.organization_id and other.coverage_id = v.coverage_id)::text || '|' ||
           (select i.status::text from public.vob_checklist_items i
             where i.vob_case_id = v.id and i.item_code = 'eligibility') || '|' ||
           (select count(*) from public.audit_events a
             where a.organization_id = v.organization_id and a.entity_type = 'vob_cases' and a.entity_id = v.id)::text || '|' ||
           (select count(*) from public.audit_events a
             where a.organization_id = v.organization_id and a.change_metadata->>'source' = 'eligibility_draft')::text || '|' ||
           (select count(*) from public.audit_events a
             where a.organization_id = v.organization_id and a.change_metadata->>'source' = 'eligibility_complete')::text
    from public.vob_cases v
    join public.insurance_coverages c on c.id = v.coverage_id
    join public.organizations o on o.id = v.organization_id
    where o.name = '${E2E_ORG_NAME}'
  `);
  const [
    code,
    queue,
    eligibility,
    effective,
    source,
    wording,
    reference,
    coverage,
    cases,
    checklist,
    audits,
    drafts,
    completes,
  ] = row.split("|");
  return { code, queue, eligibility, effective, source, wording, reference, coverage, cases, checklist, audits, drafts, completes };
}

function ensureWorkerMigration() {
  const present = psql(
    "select (to_regprocedure('public.apply_automated_eligibility(uuid,uuid,text,text,text,timestamptz,text,public.eligibility_status,date,date,text,text,text,text)') is not null)::text",
  );
  if (present === "true") {
    return;
  }
  psql(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = 'eligibility_worker_definer') then
        create role eligibility_worker_definer nologin nobypassrls noinherit;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'eligibility_worker') then
        create role eligibility_worker nologin nobypassrls noinherit;
      end if;
    end $$;
    grant eligibility_worker_definer to postgres;
  `);
  psqlFile("supabase/migrations/20261103220000_automated_eligibility_worker.sql");
}

function dropExceptionView() {
  psql(`
    drop view if exists public.eligibility_automation_exceptions;
    notify pgrst, 'reload schema';
  `);
}

function restoreExceptionView() {
  const present = psql(
    "select (to_regclass('public.eligibility_automation_exceptions') is not null)::text",
  );
  if (present === "true") {
    return;
  }
  const sql = readFileSync(
    "supabase/migrations/20261103220000_automated_eligibility_worker.sql",
    "utf8",
  );
  const start = sql.indexOf("create view public.eligibility_automation_exceptions");
  const end = sql.indexOf(";", start);
  if (start < 0 || end < 0) {
    throw new Error("Worker migration is missing the exception view");
  }
  psql(sql.slice(start, end + 1));
}

function insertFictionalHumanReview() {
  psql(`
    insert into public.vob_cases (
      organization_id, vob_code, patient_id, coverage_id, queue_status,
      current_stage, priority, eligibility_status
    )
    select o.id, 'VOB-9801', p.id, c.id, 'in_progress', 1, 'normal', 'pending'
    from public.organizations o
    join public.patients p on p.organization_id = o.id and p.patient_code = '${E2E_PATIENT_CODE}'
    join public.insurance_coverages c on c.organization_id = o.id and c.patient_id = p.id and c.coverage_rank = 1
    where o.name = '${E2E_ORG_NAME}'
      and not exists (
        select 1 from public.vob_cases existing
        where existing.organization_id = o.id and existing.vob_code = 'VOB-9801'
      );
    insert into public.vob_checklist_items (
      organization_id, vob_case_id, item_code, label, status, sort_order
    )
    select v.organization_id, v.id, 'eligibility', 'Verify eligibility', 'missing', 1
    from public.vob_cases v
    join public.organizations o on o.id = v.organization_id
    where o.name = '${E2E_ORG_NAME}' and v.vob_code = 'VOB-9801'
      and not exists (
        select 1 from public.vob_checklist_items item
        where item.vob_case_id = v.id and item.item_code = 'eligibility'
      );
    insert into public.eligibility_automation_attempts (
      organization_id, vob_case_id, idempotency_key, transaction_id, adapter,
      outcome, reason, fingerprint, received_at
    )
    select v.organization_id, v.id, 'txn-e2e-review', 'txn-e2e-review', 'simulated-payer',
      'human_review', 'Payer benefit status was pending', 'e2e-review', timestamptz '2026-11-03 18:00:00+00'
    from public.vob_cases v
    join public.organizations o on o.id = v.organization_id
    where o.name = '${E2E_ORG_NAME}' and v.vob_code = 'VOB-9801'
      and not exists (
        select 1 from public.eligibility_automation_attempts attempt
        where attempt.organization_id = v.organization_id and attempt.idempotency_key = 'txn-e2e-review'
      );
  `);
}

function removeFictionalHumanReview() {
  psql(`
    do $$
    declare
      v_org uuid;
    begin
      select id into v_org from public.organizations where name = '${E2E_ORG_NAME}';
      if v_org is null or to_regclass('public.eligibility_automation_attempts') is null then
        return;
      end if;
      alter table public.eligibility_automation_evidence disable trigger eligibility_automation_evidence_append_only;
      alter table public.eligibility_automation_attempts disable trigger eligibility_automation_attempts_append_only;
      delete from public.eligibility_automation_evidence where organization_id = v_org and vob_case_id in (
        select id from public.vob_cases where organization_id = v_org and vob_code = 'VOB-9801'
      );
      delete from public.eligibility_automation_attempts where organization_id = v_org and idempotency_key = 'txn-e2e-review';
      alter table public.eligibility_automation_attempts enable trigger eligibility_automation_attempts_append_only;
      alter table public.eligibility_automation_evidence enable trigger eligibility_automation_evidence_append_only;
      delete from public.vob_checklist_items where vob_case_id in (
        select id from public.vob_cases where organization_id = v_org and vob_code = 'VOB-9801'
      );
      delete from public.audit_events where organization_id = v_org and entity_id in (
        select id from public.vob_cases where organization_id = v_org and vob_code = 'VOB-9801'
      );
      delete from public.vob_cases where organization_id = v_org and vob_code = 'VOB-9801';
    end $$;
  `);
}

module.exports = {
  cleanupLocalFixture,
  dropExceptionView,
  ensureWorkerMigration,
  insertFictionalHumanReview,
  readLocalCaseState,
  removeFictionalHumanReview,
  restoreExceptionView,
  seedLocalFixture,
};
