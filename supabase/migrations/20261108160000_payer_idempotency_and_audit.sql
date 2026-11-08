-- Durable idempotency and append-only audit for future payer operations.
-- This migration does not connect a payer and cannot record a live payer call.
-- It is not applied to a hosted database by this change.

create table public.payer_idempotency_ledger (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  entry_kind text not null,
  idempotency_key text not null,
  operation text not null,
  fingerprint text not null,
  adapter_version text not null,
  sequence integer,
  case_anchor uuid,
  state text not null,
  attempt_count integer not null default 1,
  next_retry_at timestamptz,
  payer_call_made boolean not null default false,
  created_at timestamptz not null default now(),
  constraint payer_idempotency_key_unique unique (organization_id, entry_kind, idempotency_key),
  constraint payer_idempotency_kind_check check (entry_kind in ('request', 'response')),
  constraint payer_idempotency_operation_check check (
    operation in (
      'eligibility_inquiry',
      'authorization_submission',
      'status_inquiry',
      'decision_retrieval'
    )
  ),
  constraint payer_idempotency_key_format check (idempotency_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'),
  constraint payer_idempotency_fingerprint_format check (fingerprint ~ '^[0-9a-f]{64}$'),
  constraint payer_idempotency_version_format check (adapter_version ~ '^[A-Za-z0-9._-]{1,32}$'),
  constraint payer_idempotency_state_check check (
    state in ('received', 'processing', 'completed', 'failed', 'quarantined')
  ),
  constraint payer_idempotency_attempt_check check (attempt_count between 1 and 3),
  constraint payer_idempotency_sequence_check check (sequence is null or sequence >= 1),
  constraint payer_idempotency_response_sequence_check check (
    entry_kind <> 'response' or sequence is not null
  ),
  constraint payer_idempotency_no_live_call check (payer_call_made = false)
);

create index payer_idempotency_case_sequence_idx
  on public.payer_idempotency_ledger (organization_id, case_anchor, sequence);

create table public.payer_operation_audit (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  operation text not null,
  actor_member_id uuid,
  idempotency_key text not null,
  occurred_at timestamptz not null default now(),
  outcome text not null,
  adapter_version text not null,
  failure_category text,
  constraint payer_operation_audit_operation_check check (
    operation in (
      'eligibility_inquiry',
      'authorization_submission',
      'status_inquiry',
      'decision_retrieval'
    )
  ),
  constraint payer_operation_audit_outcome_check check (
    outcome in (
      'accepted',
      'replay',
      'conflict',
      'out_of_order',
      'failed',
      'retry_scheduled',
      'retry_exhausted'
    )
  ),
  constraint payer_operation_audit_category_check check (
    failure_category is null or failure_category in (
      'duplicate',
      'conflict',
      'out_of_order',
      'transient',
      'permanent',
      'retry_exhausted',
      'missing_facts'
    )
  ),
  constraint payer_operation_audit_key_format check (idempotency_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'),
  constraint payer_operation_audit_version_format check (adapter_version ~ '^[A-Za-z0-9._-]{1,32}$'),
  constraint payer_operation_audit_actor_fk
    foreign key (organization_id, actor_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create table public.payer_operation_exceptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  idempotency_key text not null,
  category text not null,
  opened_at timestamptz not null default now(),
  resolved_at timestamptz,
  constraint payer_operation_exceptions_category_check check (
    category in (
      'duplicate',
      'conflict',
      'out_of_order',
      'transient',
      'permanent',
      'retry_exhausted',
      'missing_facts'
    )
  ),
  constraint payer_operation_exceptions_key_format check (
    idempotency_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'
  )
);

create unique index payer_operation_exceptions_open_unique
  on public.payer_operation_exceptions (organization_id, idempotency_key, category)
  where resolved_at is null;

create function public.record_payer_idempotency_attempt(
  p_organization_id uuid,
  p_entry_kind text,
  p_idempotency_key text,
  p_operation text,
  p_fingerprint text,
  p_adapter_version text,
  p_sequence integer,
  p_case_anchor uuid,
  p_failure_category text
)
returns table (
  result_outcome text,
  result_state text,
  result_attempt_count integer,
  result_exception_category text
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_member uuid;
  v_existing public.payer_idempotency_ledger%rowtype;
  v_max_sequence integer;
  v_attempt integer;
  v_state text;
  v_outcome text;
  v_category text;
begin
  if p_organization_id is null or auth.uid() is null then
    raise exception 'organization context is required'
      using errcode = '42501';
  end if;
  if not app_private.is_operational(p_organization_id) then
    raise exception 'operational membership is required'
      using errcode = '42501';
  end if;
  if p_entry_kind not in ('request', 'response')
     or p_operation not in (
       'eligibility_inquiry',
       'authorization_submission',
       'status_inquiry',
       'decision_retrieval'
     )
     or p_idempotency_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'
     or p_fingerprint !~ '^[0-9a-f]{64}$'
     or p_adapter_version !~ '^[A-Za-z0-9._-]{1,32}$'
     or (p_entry_kind = 'response' and (p_sequence is null or p_sequence < 1))
     or (p_failure_category is not null and p_failure_category not in ('transient', 'permanent', 'missing_facts'))
  then
    raise exception 'payer idempotency input is not valid'
      using errcode = '22023';
  end if;

  select m.id into v_member
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.profile_id = auth.uid()
    and m.status = 'active'
  limit 1;
  if v_member is null then
    raise exception 'operational membership is required'
      using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_organization_id::text || ':' || p_entry_kind || ':' || p_idempotency_key, 0)
  );

  select * into v_existing
  from public.payer_idempotency_ledger
  where organization_id = p_organization_id
    and entry_kind = p_entry_kind
    and idempotency_key = p_idempotency_key;

  if v_existing.id is not null and v_existing.fingerprint <> p_fingerprint then
    update public.payer_idempotency_ledger
    set state = 'quarantined'
    where id = v_existing.id;
    insert into public.payer_operation_exceptions (organization_id, idempotency_key, category)
    values (p_organization_id, p_idempotency_key, 'conflict')
    on conflict (organization_id, idempotency_key, category) where resolved_at is null do nothing;
    insert into public.payer_operation_audit (
      organization_id, operation, actor_member_id, idempotency_key, outcome, adapter_version, failure_category
    ) values (
      p_organization_id, p_operation, v_member, p_idempotency_key, 'conflict', p_adapter_version, 'conflict'
    );
    result_outcome := 'conflict';
    result_state := 'quarantined';
    result_attempt_count := v_existing.attempt_count;
    result_exception_category := 'conflict';
    return next;
    return;
  end if;

  if v_existing.id is not null
     and v_existing.fingerprint = p_fingerprint
     and v_existing.state in ('completed', 'quarantined') then
    insert into public.payer_operation_audit (
      organization_id, operation, actor_member_id, idempotency_key, outcome, adapter_version, failure_category
    ) values (
      p_organization_id, p_operation, v_member, p_idempotency_key, 'replay', p_adapter_version, null
    );
    result_outcome := 'replay';
    result_state := v_existing.state;
    result_attempt_count := v_existing.attempt_count;
    result_exception_category := null;
    return next;
    return;
  end if;

  if p_entry_kind = 'response' and p_case_anchor is not null and p_failure_category is null then
    select max(sequence) into v_max_sequence
    from public.payer_idempotency_ledger
    where organization_id = p_organization_id
      and case_anchor = p_case_anchor
      and entry_kind = 'response'
      and state = 'completed';
    if v_max_sequence is not null and p_sequence < v_max_sequence and v_existing.id is null then
      insert into public.payer_idempotency_ledger (
        organization_id, entry_kind, idempotency_key, operation, fingerprint, adapter_version,
        sequence, case_anchor, state, payer_call_made
      ) values (
        p_organization_id, p_entry_kind, p_idempotency_key, p_operation, p_fingerprint, p_adapter_version,
        p_sequence, p_case_anchor, 'quarantined', false
      );
      insert into public.payer_operation_exceptions (organization_id, idempotency_key, category)
      values (p_organization_id, p_idempotency_key, 'out_of_order')
      on conflict (organization_id, idempotency_key, category) where resolved_at is null do nothing;
      insert into public.payer_operation_audit (
        organization_id, operation, actor_member_id, idempotency_key, outcome, adapter_version, failure_category
      ) values (
        p_organization_id, p_operation, v_member, p_idempotency_key, 'out_of_order', p_adapter_version, 'out_of_order'
      );
      result_outcome := 'out_of_order';
      result_state := 'quarantined';
      result_attempt_count := 1;
      result_exception_category := 'out_of_order';
      return next;
      return;
    end if;
  end if;

  if p_failure_category is null then
    if v_existing.id is null then
      insert into public.payer_idempotency_ledger (
        organization_id, entry_kind, idempotency_key, operation, fingerprint, adapter_version,
        sequence, case_anchor, state, attempt_count, payer_call_made
      ) values (
        p_organization_id, p_entry_kind, p_idempotency_key, p_operation, p_fingerprint, p_adapter_version,
        p_sequence, p_case_anchor, 'received', 1, false
      );
      update public.payer_idempotency_ledger
      set state = 'processing'
      where organization_id = p_organization_id
        and entry_kind = p_entry_kind
        and idempotency_key = p_idempotency_key;
      update public.payer_idempotency_ledger
      set state = 'completed'
      where organization_id = p_organization_id
        and entry_kind = p_entry_kind
        and idempotency_key = p_idempotency_key;
    else
      update public.payer_idempotency_ledger
      set state = 'completed', next_retry_at = null
      where id = v_existing.id;
    end if;
    update public.payer_operation_exceptions
    set resolved_at = pg_catalog.now()
    where organization_id = p_organization_id
      and idempotency_key = p_idempotency_key
      and category in ('transient', 'missing_facts')
      and resolved_at is null;
    insert into public.payer_operation_audit (
      organization_id, operation, actor_member_id, idempotency_key, outcome, adapter_version, failure_category
    ) values (
      p_organization_id, p_operation, v_member, p_idempotency_key, 'accepted', p_adapter_version, null
    );
    result_outcome := 'accepted';
    result_state := 'completed';
    result_attempt_count := coalesce(v_existing.attempt_count, 1);
    result_exception_category := null;
    return next;
    return;
  end if;

  if p_failure_category = 'transient' then
    v_attempt := least(coalesce(v_existing.attempt_count, 0) + 1, 3);
    v_state := 'failed';
    if v_attempt < 3 then
      v_outcome := 'retry_scheduled';
      v_category := 'transient';
    else
      v_outcome := 'retry_exhausted';
      v_category := 'retry_exhausted';
    end if;
  else
    v_attempt := case when v_existing.id is null then 1 else v_existing.attempt_count end;
    v_state := 'failed';
    v_outcome := 'failed';
    v_category := p_failure_category;
  end if;

  if v_category = 'retry_exhausted' then
    update public.payer_operation_exceptions
    set resolved_at = pg_catalog.now()
    where organization_id = p_organization_id
      and idempotency_key = p_idempotency_key
      and category = 'transient'
      and resolved_at is null;
  end if;

  if v_existing.id is null then
    insert into public.payer_idempotency_ledger (
      organization_id, entry_kind, idempotency_key, operation, fingerprint, adapter_version,
      sequence, case_anchor, state, attempt_count, next_retry_at, payer_call_made
    ) values (
      p_organization_id, p_entry_kind, p_idempotency_key, p_operation, p_fingerprint, p_adapter_version,
      p_sequence, p_case_anchor, v_state, v_attempt,
      case when v_outcome = 'retry_scheduled'
        then pg_catalog.now() + (case when v_attempt = 1 then interval '1 second' else interval '4 seconds' end)
        else null
      end,
      false
    );
  else
    update public.payer_idempotency_ledger
    set state = v_state,
        attempt_count = v_attempt,
        next_retry_at = case when v_outcome = 'retry_scheduled'
          then pg_catalog.now() + (case when v_attempt = 1 then interval '1 second' else interval '4 seconds' end)
          else null
        end
    where id = v_existing.id;
  end if;
  insert into public.payer_operation_exceptions (organization_id, idempotency_key, category)
  values (p_organization_id, p_idempotency_key, v_category)
  on conflict (organization_id, idempotency_key, category) where resolved_at is null do nothing;
  insert into public.payer_operation_audit (
    organization_id, operation, actor_member_id, idempotency_key, outcome, adapter_version, failure_category
  ) values (
    p_organization_id, p_operation, v_member, p_idempotency_key, v_outcome, p_adapter_version, v_category
  );
  result_outcome := v_outcome;
  result_state := v_state;
  result_attempt_count := v_attempt;
  result_exception_category := v_category;
  return next;
end;
$$;

revoke all on function public.record_payer_idempotency_attempt(
  uuid, text, text, text, text, text, integer, uuid, text
) from public, anon, authenticated, service_role;
grant execute on function public.record_payer_idempotency_attempt(
  uuid, text, text, text, text, text, integer, uuid, text
) to authenticated;

alter table public.payer_idempotency_ledger enable row level security;
alter table public.payer_operation_audit enable row level security;
alter table public.payer_operation_exceptions enable row level security;

revoke all on table public.payer_idempotency_ledger from public, anon, authenticated, service_role;
revoke all on table public.payer_operation_audit from public, anon, authenticated, service_role;
revoke all on table public.payer_operation_exceptions from public, anon, authenticated, service_role;

grant select, insert, update on public.payer_idempotency_ledger to authenticated;
grant select, insert on public.payer_operation_audit to authenticated;
grant select, insert, update on public.payer_operation_exceptions to authenticated;

create policy payer_idempotency_select_operational
on public.payer_idempotency_ledger
for select to authenticated
using (app_private.is_operational(organization_id));

create policy payer_idempotency_insert_operational
on public.payer_idempotency_ledger
for insert to authenticated
with check (app_private.is_operational(organization_id) and payer_call_made = false);

create policy payer_idempotency_update_operational
on public.payer_idempotency_ledger
for update to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id) and payer_call_made = false);

create policy payer_operation_audit_select_operational
on public.payer_operation_audit
for select to authenticated
using (app_private.is_operational(organization_id));

create policy payer_operation_audit_insert_operational
on public.payer_operation_audit
for insert to authenticated
with check (app_private.is_operational(organization_id));

create policy payer_operation_exceptions_select_operational
on public.payer_operation_exceptions
for select to authenticated
using (app_private.is_operational(organization_id));

create policy payer_operation_exceptions_insert_operational
on public.payer_operation_exceptions
for insert to authenticated
with check (app_private.is_operational(organization_id));

create policy payer_operation_exceptions_update_operational
on public.payer_operation_exceptions
for update to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id));

create function app_private.reject_payer_ledger_identity_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id
     or new.entry_kind is distinct from old.entry_kind
     or new.idempotency_key is distinct from old.idempotency_key
     or new.operation is distinct from old.operation
     or new.fingerprint is distinct from old.fingerprint
     or new.adapter_version is distinct from old.adapter_version
     or new.sequence is distinct from old.sequence
     or new.case_anchor is distinct from old.case_anchor
     or new.payer_call_made
  then
    raise exception 'payer idempotency identity is immutable'
      using errcode = '55000';
  end if;
  return new;
end;
$$;

create function app_private.reject_payer_exception_identity_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id
     or new.idempotency_key is distinct from old.idempotency_key
     or new.category is distinct from old.category
     or new.opened_at is distinct from old.opened_at
     or (old.resolved_at is not null and new.resolved_at is distinct from old.resolved_at)
  then
    raise exception 'payer exception identity is immutable'
      using errcode = '55000';
  end if;
  return new;
end;
$$;

revoke all on function app_private.reject_payer_ledger_identity_change() from public, anon, authenticated, service_role;
revoke all on function app_private.reject_payer_exception_identity_change() from public, anon, authenticated, service_role;
grant execute on function app_private.reject_payer_ledger_identity_change() to authenticated;
grant execute on function app_private.reject_payer_exception_identity_change() to authenticated;

create trigger payer_operation_audit_append_only
before update or delete on public.payer_operation_audit
for each row execute function app_private.reject_mutation();

create trigger payer_idempotency_identity_lock
before update on public.payer_idempotency_ledger
for each row execute function app_private.reject_payer_ledger_identity_change();

create trigger payer_operation_exceptions_identity_lock
before update on public.payer_operation_exceptions
for each row execute function app_private.reject_payer_exception_identity_change();

create trigger payer_idempotency_reject_org_change
before update on public.payer_idempotency_ledger
for each row execute function app_private.reject_organization_change();

create trigger payer_operation_exceptions_reject_org_change
before update on public.payer_operation_exceptions
for each row execute function app_private.reject_organization_change();

comment on table public.payer_idempotency_ledger is
  'Organization-scoped idempotency for future payer operations. payer_call_made cannot be true.';

comment on table public.payer_operation_audit is
  'Append-only operational audit. No payload, credential, clinical narrative, or member identifier column.';

comment on table public.payer_operation_exceptions is
  'One open exception per organization, key, and category. Resolved rows stay for audit.';
