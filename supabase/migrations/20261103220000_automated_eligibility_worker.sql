-- Phase 3C.2 automated eligibility worker.
-- Prepared for review. Do not apply until the roles below are approved.
-- CREATE ROLE cannot run inside this migration transaction. Create them first,
-- outside a transaction, with no passwords in this file:
--   create role eligibility_worker_definer nologin nobypassrls noinherit;
--   create role eligibility_worker nologin nobypassrls noinherit;
--   grant eligibility_worker_definer to postgres;
-- Each organization later gets its own login, outside this migration:
--   create role eligibility_runtime_<org> login nobypassrls noinherit;
--   grant eligibility_worker to eligibility_runtime_<org>;
--   insert into app_private.eligibility_worker_scopes (runtime_role, organization_id)
--   values ('eligibility_runtime_<org>', '<organization uuid>');
-- The runtime must SET ROLE eligibility_worker. It is not a member of the definer.
-- No organization is granted in this migration.
-- The function does not call save_vob_eligibility and does not set a JWT.

do $worker_role$
begin
  if exists (
    select 1
    from pg_catalog.pg_roles
    where rolname in ('eligibility_worker', 'eligibility_worker_definer')
      and (rolbypassrls or rolcanlogin or rolinherit)
  ) or not exists (
    select 1 from pg_catalog.pg_roles where rolname = 'eligibility_worker'
  ) or not exists (
    select 1 from pg_catalog.pg_roles where rolname = 'eligibility_worker_definer'
  ) then
    raise exception 'Create eligibility_worker and eligibility_worker_definer as NOLOGIN NOBYPASSRLS NOINHERIT'
      using errcode = '42501';
  end if;
  if pg_catalog.pg_has_role('eligibility_worker', 'eligibility_worker_definer', 'member')
     or pg_catalog.pg_has_role('authenticated', 'eligibility_worker', 'member')
     or pg_catalog.pg_has_role('anon', 'eligibility_worker', 'member')
     or pg_catalog.pg_has_role('service_role', 'eligibility_worker', 'member')
     or not pg_catalog.pg_has_role('postgres', 'eligibility_worker_definer', 'member') then
    raise exception 'postgres must be a member of eligibility_worker_definer so this migration can assign function ownership. authenticated, anon, and service_role must not be members of eligibility_worker.'
      using errcode = '42501';
  end if;
end;
$worker_role$;

create table app_private.eligibility_worker_scopes (
  runtime_role text primary key,
  organization_id uuid not null unique references public.organizations (id) on delete restrict,
  created_at timestamptz not null default pg_catalog.now(),
  constraint eligibility_worker_scopes_role_name check (
    runtime_role ~ '^eligibility_runtime_[a-z0-9_]+$'
  )
);

create function app_private.assert_eligibility_runtime_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $assert_runtime$
declare
  v_role pg_catalog.pg_roles;
begin
  select * into v_role
  from pg_catalog.pg_roles
  where rolname = new.runtime_role;
  if not found
     or not v_role.rolcanlogin
     or v_role.rolinherit
     or v_role.rolbypassrls
     or v_role.rolsuper then
    raise exception 'Eligibility runtime must be LOGIN, NOINHERIT, and NOBYPASSRLS'
      using errcode = '42501';
  end if;
  if not pg_catalog.pg_has_role(new.runtime_role, 'eligibility_worker', 'member')
     or pg_catalog.pg_has_role(new.runtime_role, 'eligibility_worker_definer', 'member') then
    raise exception 'Eligibility runtime must be a member of eligibility_worker and not the definer'
      using errcode = '42501';
  end if;
  if exists (
    select 1
    from pg_catalog.pg_auth_members membership
    where membership.roleid = 'eligibility_worker'::pg_catalog.regrole
      and membership.member = v_role.oid
      and membership.admin_option
  ) then
    raise exception 'Eligibility runtime must not administer eligibility_worker'
      using errcode = '42501';
  end if;
  return new;
end;
$assert_runtime$;

revoke all on function app_private.assert_eligibility_runtime_scope() from public;

create trigger eligibility_worker_scopes_assert_runtime
before insert or update on app_private.eligibility_worker_scopes
for each row execute function app_private.assert_eligibility_runtime_scope();

alter table app_private.eligibility_worker_scopes enable row level security;

create table public.eligibility_automation_attempts (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  organization_id uuid not null,
  vob_case_id uuid not null,
  idempotency_key text not null,
  transaction_id text not null,
  adapter text not null,
  outcome text not null,
  reason text not null,
  fingerprint text not null,
  eligibility_status public.eligibility_status,
  received_at timestamptz not null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint eligibility_automation_attempts_org_id_unique unique (organization_id, id),
  constraint eligibility_automation_attempts_org_key_unique unique (organization_id, idempotency_key),
  constraint eligibility_automation_attempts_case_fk
    foreign key (organization_id, vob_case_id)
    references public.vob_cases (organization_id, id)
    on delete restrict,
  constraint eligibility_automation_attempts_key_length check (
    idempotency_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  ),
  constraint eligibility_automation_attempts_same_transaction check (transaction_id = idempotency_key),
  constraint eligibility_automation_attempts_adapter_check check (adapter = 'simulated-payer'),
  constraint eligibility_automation_attempts_outcome_check check (
    outcome in ('accepted', 'retryable', 'human_review')
  ),
  constraint eligibility_automation_attempts_accepted_status check (
    (outcome = 'accepted' and eligibility_status in ('active', 'inactive'))
    or (outcome <> 'accepted' and eligibility_status is null)
  )
);

create index eligibility_automation_attempts_case_idx
  on public.eligibility_automation_attempts (organization_id, vob_case_id, received_at desc);

create trigger eligibility_automation_attempts_append_only
before update or delete on public.eligibility_automation_attempts
for each row execute function app_private.reject_mutation();

create table public.eligibility_automation_evidence (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  organization_id uuid not null,
  vob_case_id uuid not null,
  attempt_id uuid not null,
  payload jsonb not null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint eligibility_automation_evidence_org_id_unique unique (organization_id, id),
  constraint eligibility_automation_evidence_attempt_fk
    foreign key (organization_id, attempt_id)
    references public.eligibility_automation_attempts (organization_id, id)
    on delete restrict,
  constraint eligibility_automation_evidence_case_fk
    foreign key (organization_id, vob_case_id)
    references public.vob_cases (organization_id, id)
    on delete restrict,
  constraint eligibility_automation_evidence_payload_object check (
    pg_catalog.jsonb_typeof(payload) = 'object'
  )
);

create trigger eligibility_automation_evidence_append_only
before update or delete on public.eligibility_automation_evidence
for each row execute function app_private.reject_mutation();

comment on table public.eligibility_automation_evidence is
  'Append-only simulated payer evidence. Operational members can read it. Schedulers cannot. Audit rows do not copy this payload.';

create or replace function public.apply_automated_eligibility(
  p_organization_id uuid,
  p_vob_case_id uuid,
  p_idempotency_key text,
  p_transaction_id text,
  p_adapter text,
  p_received_at timestamptz,
  p_outcome text,
  p_eligibility_status public.eligibility_status,
  p_effective_on date,
  p_termination_on date,
  p_coverage_status_text text,
  p_verification_source text,
  p_reference_number text,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = ''
set row_security = on
as $$
declare
  v_case record;
  v_outcome text;
  v_status public.eligibility_status;
  v_effective date;
  v_termination date;
  v_wording text;
  v_source text;
  v_reference text;
  v_reason text;
  v_fingerprint text;
  v_existing record;
  v_attempt_id uuid;
  v_audit_status text;
begin
  if not exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = p_organization_id
  ) then
    raise exception 'Worker is not scoped to this organization' using errcode = '42501';
  end if;

  if p_adapter is distinct from 'simulated-payer' then
    raise exception 'Only the simulated payer adapter is accepted' using errcode = '23514';
  end if;
  if p_outcome not in ('accepted', 'retryable', 'human_review') then
    raise exception 'Automation outcome is not supported' using errcode = '23514';
  end if;
  if p_idempotency_key is distinct from p_transaction_id
     or p_idempotency_key is null
     or p_idempotency_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' then
    raise exception 'Idempotency key must be an opaque transaction token' using errcode = '23514';
  end if;
  if p_received_at is null or p_reason is null or pg_catalog.char_length(pg_catalog.btrim(p_reason)) = 0 then
    raise exception 'Automation attempt needs a received time and reason' using errcode = '23514';
  end if;

  select id, organization_id, queue_status, completed_at
    into v_case
  from public.vob_cases
  where id = p_vob_case_id
    and organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'Verification case not found' using errcode = 'P0002';
  end if;

  if v_case.completed_at is not null
     or v_case.queue_status not in (
       'not_started'::public.vob_queue_status,
       'in_progress'::public.vob_queue_status,
       'needs_review'::public.vob_queue_status
     ) then
    raise exception 'Eligibility can be saved only while the verification case is open'
      using errcode = 'P0003';
  end if;

  v_reason := pg_catalog.btrim(p_reason);
  if pg_catalog.char_length(v_reason) > 200 then
    raise exception 'Automation reason exceeds the allowed length' using errcode = '23514';
  end if;

  v_outcome := p_outcome;
  if v_outcome = 'accepted' then
    v_wording := nullif(pg_catalog.btrim(coalesce(p_coverage_status_text, '')), '');
    v_source := nullif(pg_catalog.btrim(coalesce(p_verification_source, '')), '');
    v_reference := nullif(pg_catalog.btrim(coalesce(p_reference_number, '')), '');
    if p_eligibility_status is null
       or p_eligibility_status not in (
         'active'::public.eligibility_status,
         'inactive'::public.eligibility_status
       ) then
      raise exception 'Accepted automation requires active or inactive eligibility'
        using errcode = '23514';
    end if;
    if v_source is null or p_effective_on is null then
      raise exception 'Accepted automation requires a source and effective date'
        using errcode = '23514';
    end if;
    if p_termination_on is not null and p_termination_on < p_effective_on then
      raise exception 'Eligibility end date is before the effective date' using errcode = '23514';
    end if;
    if pg_catalog.char_length(v_wording) > 500
       or pg_catalog.char_length(v_source) > 200
       or pg_catalog.char_length(v_reference) > 100 then
      raise exception 'Eligibility text exceeds the allowed length' using errcode = '23514';
    end if;
    v_status := p_eligibility_status;
    v_effective := p_effective_on;
    v_termination := p_termination_on;
    v_audit_status := p_eligibility_status::text;
  else
    v_status := null;
    v_effective := null;
    v_termination := null;
    v_wording := null;
    v_source := null;
    v_reference := null;
    v_audit_status := null;
  end if;

  v_fingerprint := p_vob_case_id::text
    || pg_catalog.chr(31)
    || v_outcome
    || pg_catalog.chr(31)
    || coalesce(v_status::text, '')
    || pg_catalog.chr(31)
    || coalesce(v_effective::text, '')
    || pg_catalog.chr(31)
    || coalesce(v_termination::text, '')
    || pg_catalog.chr(31)
    || coalesce(v_wording, '')
    || pg_catalog.chr(31)
    || coalesce(v_source, '')
    || pg_catalog.chr(31)
    || coalesce(v_reference, '');

  select id, vob_case_id, fingerprint, outcome
    into v_existing
  from public.eligibility_automation_attempts
  where organization_id = p_organization_id
    and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.vob_case_id = p_vob_case_id
       and v_existing.fingerprint = v_fingerprint
       and v_existing.outcome = v_outcome then
      return 'replay';
    end if;
    raise exception 'Automation transaction was already used for a different result'
      using errcode = '23505';
  end if;

  insert into public.eligibility_automation_attempts (
    organization_id, vob_case_id, idempotency_key, transaction_id, adapter,
    outcome, reason, fingerprint, eligibility_status, received_at
  ) values (
    p_organization_id, p_vob_case_id, p_idempotency_key, p_transaction_id, p_adapter,
    v_outcome, v_reason, v_fingerprint, v_status, p_received_at
  )
  on conflict (organization_id, idempotency_key) do nothing
  returning id into v_attempt_id;

  if v_attempt_id is null then
    select id, vob_case_id, fingerprint, outcome
      into v_existing
    from public.eligibility_automation_attempts
    where organization_id = p_organization_id
      and idempotency_key = p_idempotency_key;
    if found
       and v_existing.vob_case_id = p_vob_case_id
       and v_existing.fingerprint = v_fingerprint
       and v_existing.outcome = v_outcome then
      return 'replay';
    end if;
    raise exception 'Automation transaction was already used for a different result'
      using errcode = '23505';
  end if;

  if v_outcome = 'accepted' then
    update public.vob_cases
    set eligibility_status = v_status,
        eligibility_effective_on = v_effective,
        eligibility_termination_on = v_termination,
        coverage_status_text = v_wording,
        verification_source = v_source,
        eligibility_reference_number = v_reference
    where id = v_case.id
      and organization_id = v_case.organization_id;

    update public.vob_checklist_items
    set status = 'complete'::public.checklist_state
    where organization_id = v_case.organization_id
      and vob_case_id = v_case.id
      and item_code = 'eligibility';
    if not found then
      raise exception 'Eligibility checklist item not found' using errcode = 'P0002';
    end if;
  end if;

  insert into public.eligibility_automation_evidence (
    organization_id, vob_case_id, attempt_id, payload
  ) values (
    p_organization_id,
    p_vob_case_id,
    v_attempt_id,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'adapter', p_adapter,
      'transaction_id', p_transaction_id,
      'received_at', p_received_at,
      'outcome', v_outcome,
      'reason', v_reason,
      'eligibility_status', v_audit_status,
      'effective_on', v_effective,
      'termination_on', v_termination,
      'coverage_wording', v_wording,
      'verification_source', v_source,
      'reference_number', v_reference
    ))
  );

  insert into public.audit_events (
    organization_id, actor_profile_id, actor_member_id,
    action, entity_type, entity_id, change_metadata
  ) values (
    p_organization_id, null, null,
    'update', 'vob_cases', p_vob_case_id,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'source', 'eligibility_automation',
      'adapter', p_adapter,
      'outcome', v_outcome,
      'eligibility_status', v_audit_status
    ))
  );

  return v_outcome;
end;
$$;

comment on function public.apply_automated_eligibility(
  uuid, uuid, text, text, text, timestamptz, text, public.eligibility_status,
  date, date, text, text, text, text
) is
  'Organization-scoped simulated eligibility worker. The runtime login must SET ROLE eligibility_worker. Table writes run as eligibility_worker_definer. Accepted active or inactive findings update one open case. Retry and human review do not change eligibility columns. A repeated transaction id returns replay and does not write again.';

grant usage, create on schema public to eligibility_worker_definer;

alter function public.apply_automated_eligibility(
  uuid, uuid, text, text, text, timestamptz, text, public.eligibility_status,
  date, date, text, text, text, text
) owner to eligibility_worker_definer;

revoke admin option for eligibility_worker_definer from postgres;

revoke all on function public.apply_automated_eligibility(
  uuid, uuid, text, text, text, timestamptz, text, public.eligibility_status,
  date, date, text, text, text, text
) from public;
revoke all on function public.apply_automated_eligibility(
  uuid, uuid, text, text, text, timestamptz, text, public.eligibility_status,
  date, date, text, text, text, text
) from anon;
revoke all on function public.apply_automated_eligibility(
  uuid, uuid, text, text, text, timestamptz, text, public.eligibility_status,
  date, date, text, text, text, text
) from authenticated;
revoke all on function public.apply_automated_eligibility(
  uuid, uuid, text, text, text, timestamptz, text, public.eligibility_status,
  date, date, text, text, text, text
) from eligibility_worker_definer;
revoke all on function public.save_vob_eligibility(
  uuid, uuid, public.eligibility_status, date, date, text, text, text, boolean
) from eligibility_worker;
revoke all on function public.save_vob_eligibility(
  uuid, uuid, public.eligibility_status, date, date, text, text, text, boolean
) from eligibility_worker_definer;

do $revoke_service_role$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all on function public.apply_automated_eligibility(uuid, uuid, text, text, text, timestamptz, text, public.eligibility_status, date, date, text, text, text, text) from service_role';
  end if;
end;
$revoke_service_role$;

grant execute on function public.apply_automated_eligibility(
  uuid, uuid, text, text, text, timestamptz, text, public.eligibility_status,
  date, date, text, text, text, text
) to eligibility_worker;

create view public.eligibility_automation_exceptions
with (security_invoker = true) as
select
  latest.organization_id,
  latest.vob_case_id,
  latest.outcome,
  latest.reason,
  latest.received_at
from public.eligibility_automation_attempts latest
join public.vob_cases vob_case
  on vob_case.id = latest.vob_case_id
 and vob_case.organization_id = latest.organization_id
where latest.outcome = 'human_review'
  and vob_case.completed_at is null
  and vob_case.queue_status in (
    'not_started'::public.vob_queue_status,
    'in_progress'::public.vob_queue_status,
    'needs_review'::public.vob_queue_status
  )
  and latest.id = (
    select recent.id
    from public.eligibility_automation_attempts recent
    where recent.organization_id = latest.organization_id
      and recent.vob_case_id = latest.vob_case_id
    order by recent.received_at desc, recent.created_at desc
    limit 1
  );

comment on view public.eligibility_automation_exceptions is
  'Open cases whose latest automation attempt needs a person. The view uses the caller row level security and omits evidence payloads.';

alter table public.eligibility_automation_attempts enable row level security;
alter table public.eligibility_automation_evidence enable row level security;

do $revoke_new_tables$
declare
  v_relation text;
begin
  foreach v_relation in array array[
    'eligibility_automation_attempts',
    'eligibility_automation_evidence',
    'eligibility_automation_exceptions'
  ]
  loop
    execute format('revoke all on table public.%I from public', v_relation);
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
      execute format('revoke all on table public.%I from anon', v_relation);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
      execute format('revoke all on table public.%I from authenticated', v_relation);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
      execute format('revoke all on table public.%I from service_role', v_relation);
    end if;
    execute format('revoke all on table public.%I from eligibility_worker', v_relation);
  end loop;
  revoke all on table app_private.eligibility_worker_scopes from public;
end;
$revoke_new_tables$;

grant select on public.eligibility_automation_attempts to authenticated;
grant select on public.eligibility_automation_evidence to authenticated;
grant select on public.eligibility_automation_exceptions to authenticated;

revoke all on schema app_private from eligibility_worker;
grant usage on schema app_private to eligibility_worker_definer;
grant execute on function app_private.touch_updated_at() to eligibility_worker_definer;
grant execute on function app_private.reject_mutation() to eligibility_worker_definer;
grant execute on function app_private.reject_organization_change() to eligibility_worker_definer;
grant execute on function app_private.sanitize_audit_event() to eligibility_worker_definer;

grant select on public.vob_cases to eligibility_worker_definer;
grant update (
  eligibility_status,
  eligibility_effective_on,
  eligibility_termination_on,
  coverage_status_text,
  verification_source,
  eligibility_reference_number
) on public.vob_cases to eligibility_worker_definer;
grant select on public.vob_checklist_items to eligibility_worker_definer;
grant update (status) on public.vob_checklist_items to eligibility_worker_definer;
grant select, insert on public.eligibility_automation_attempts to eligibility_worker_definer;
grant select, insert on public.eligibility_automation_evidence to eligibility_worker_definer;
grant insert on public.audit_events to eligibility_worker_definer;
grant select on app_private.eligibility_worker_scopes to eligibility_worker_definer;

create policy eligibility_worker_scopes_select_definer
on app_private.eligibility_worker_scopes
for select
to eligibility_worker_definer
using (runtime_role = session_user::text);

create policy vob_cases_select_eligibility_definer
on public.vob_cases
for select
to eligibility_worker_definer
using (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = vob_cases.organization_id
  )
);

create policy vob_cases_update_eligibility_definer
on public.vob_cases
for update
to eligibility_worker_definer
using (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = vob_cases.organization_id
  )
)
with check (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = vob_cases.organization_id
  )
);

create policy vob_checklist_items_select_eligibility_definer
on public.vob_checklist_items
for select
to eligibility_worker_definer
using (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = vob_checklist_items.organization_id
  )
);

create policy vob_checklist_items_update_eligibility_definer
on public.vob_checklist_items
for update
to eligibility_worker_definer
using (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = vob_checklist_items.organization_id
  )
)
with check (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = vob_checklist_items.organization_id
  )
);

create policy eligibility_automation_attempts_select_operational
on public.eligibility_automation_attempts
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy eligibility_automation_attempts_select_definer
on public.eligibility_automation_attempts
for select
to eligibility_worker_definer
using (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = eligibility_automation_attempts.organization_id
  )
);

create policy eligibility_automation_attempts_insert_definer
on public.eligibility_automation_attempts
for insert
to eligibility_worker_definer
with check (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = eligibility_automation_attempts.organization_id
  )
);

create policy eligibility_automation_evidence_select_operational
on public.eligibility_automation_evidence
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy eligibility_automation_evidence_select_definer
on public.eligibility_automation_evidence
for select
to eligibility_worker_definer
using (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = eligibility_automation_evidence.organization_id
  )
);

create policy eligibility_automation_evidence_insert_definer
on public.eligibility_automation_evidence
for insert
to eligibility_worker_definer
with check (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = eligibility_automation_evidence.organization_id
  )
);

create policy audit_events_insert_eligibility_definer
on public.audit_events
for insert
to eligibility_worker_definer
with check (
  exists (
    select 1
    from app_private.eligibility_worker_scopes scope
    where scope.runtime_role = session_user::text
      and scope.organization_id = audit_events.organization_id
  )
);
