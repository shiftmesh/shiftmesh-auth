-- Append-only operational audit.
-- change_metadata is sanitized so direct identifiers and free-text narrative are not stored.

create function app_private.strip_sensitive_keys(p_value jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
  v_item jsonb;
  v_result jsonb;
  v_blocked text[] := array[
    'display_name',
    'displayname',
    'patient_name',
    'member_id',
    'group_number',
    'authorization_number',
    'payer_reference',
    'confirmation_number',
    'requirement_payer_reference',
    'follow_up_reference_number',
    'eligibility_reference_number',
    'reference_number',
    'source_notes',
    'review_notes',
    'follow_up_notes',
    'denial_explanation',
    'additional_information_detail',
    'body',
    'email'
  ];
begin
  if p_value is null then
    return '{}'::jsonb;
  elsif pg_catalog.jsonb_typeof(p_value) = 'object' then
    v_result := '{}'::jsonb;
    for v_key in
      select pg_catalog.jsonb_object_keys(p_value)
    loop
      if pg_catalog.lower(v_key) = any (v_blocked) then
        continue;
      end if;
      v_result := v_result || pg_catalog.jsonb_build_object(
        v_key,
        app_private.strip_sensitive_keys(p_value -> v_key)
      );
    end loop;
    return v_result;
  elsif pg_catalog.jsonb_typeof(p_value) = 'array' then
    v_result := '[]'::jsonb;
    for v_item in
      select value from pg_catalog.jsonb_array_elements(p_value)
    loop
      v_result := v_result || pg_catalog.jsonb_build_array(
        app_private.strip_sensitive_keys(v_item)
      );
    end loop;
    return v_result;
  else
    return p_value;
  end if;
end;
$$;

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  actor_profile_id uuid references public.profiles (id) on delete restrict,
  actor_member_id uuid,
  action public.audit_action not null,
  entity_type text not null,
  entity_id uuid not null,
  occurred_at timestamptz not null default now(),
  change_metadata jsonb not null default '{}'::jsonb,
  request_id text,
  constraint audit_events_entity_type_not_blank check (length(btrim(entity_type)) > 0),
  constraint audit_events_metadata_object check (pg_catalog.jsonb_typeof(change_metadata) = 'object'),
  constraint audit_events_actor_member_fk
    foreign key (organization_id, actor_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create index audit_events_occurred_idx
  on public.audit_events (organization_id, occurred_at desc);

create index audit_events_entity_idx
  on public.audit_events (organization_id, entity_type, entity_id);

create function app_private.sanitize_audit_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.change_metadata := app_private.strip_sensitive_keys(new.change_metadata);
  if pg_catalog.jsonb_typeof(new.change_metadata) <> 'object' then
    new.change_metadata := '{}'::jsonb;
  end if;
  return new;
end;
$$;

create trigger audit_events_sanitize
before insert on public.audit_events
for each row execute function app_private.sanitize_audit_event();

create trigger audit_events_append_only
before update or delete on public.audit_events
for each row execute function app_private.reject_mutation();

comment on table public.audit_events is
  'Append-only audit. View events are allowed for patients, insurance_coverages, vob_cases, and prior_authorization_cases. Application view logging is not wired yet.';

comment on column public.audit_events.change_metadata is
  'Operational diff only. Sensitive keys are removed on insert, including nested copies.';

comment on column public.audit_events.entity_id is
  'Not a foreign key, so the audit row can outlive retention changes and point at more than one table.';

revoke all on function app_private.strip_sensitive_keys(jsonb) from public;
revoke all on function app_private.sanitize_audit_event() from public;
