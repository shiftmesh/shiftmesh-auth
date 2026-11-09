-- Security governance facts and an append-only decision trail.
-- Recording a decision does not delete audit rows or change memberships.
-- This migration is not applied to a hosted database by this change.

create table public.security_retention_policies (
  organization_id uuid primary key references public.organizations (id) on delete restrict,
  retention_days integer not null,
  decided_on date not null,
  actor_member_id uuid not null,
  updated_at timestamptz not null default now(),
  constraint security_retention_days_check check (retention_days between 1 and 3650),
  constraint security_retention_actor_fk
    foreign key (organization_id, actor_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create table public.security_incident_assignments (
  organization_id uuid primary key references public.organizations (id) on delete restrict,
  owner_member_id uuid not null,
  assigned_on date not null,
  actor_member_id uuid not null,
  updated_at timestamptz not null default now(),
  constraint security_incident_owner_fk
    foreign key (organization_id, owner_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint security_incident_actor_fk
    foreign key (organization_id, actor_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create table public.security_control_attestations (
  organization_id uuid not null references public.organizations (id) on delete restrict,
  control_key text not null,
  attested_on date not null,
  review_due_on date,
  actor_member_id uuid not null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, control_key),
  constraint security_control_key_check check (
    control_key in (
      'business_associate_agreement',
      'security_risk_analysis',
      'workforce_training',
      'breach_assessment_procedure',
      'vendor_oversight',
      'backup_disaster_recovery',
      'storage_safeguards',
      'access_review'
    )
  ),
  constraint security_control_due_check check (review_due_on is null or review_due_on >= attested_on),
  constraint security_control_actor_fk
    foreign key (organization_id, actor_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create table public.security_governance_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  event_kind text not null,
  control_key text,
  actor_member_id uuid not null,
  subject_member_id uuid,
  occurred_at timestamptz not null default now(),
  detail_code text not null,
  constraint security_governance_event_kind_check check (
    event_kind in (
      'retention_decision',
      'maintenance_authorization',
      'incident_owner_assignment',
      'control_attestation'
    )
  ),
  constraint security_governance_detail_check check (detail_code ~ '^[a-z0-9_]{1,40}$'),
  constraint security_governance_control_check check (
    control_key is null or control_key in (
      'business_associate_agreement',
      'security_risk_analysis',
      'workforce_training',
      'breach_assessment_procedure',
      'vendor_oversight',
      'backup_disaster_recovery',
      'storage_safeguards',
      'access_review',
      'payer_operation_audit'
    )
  ),
  constraint security_governance_actor_fk
    foreign key (organization_id, actor_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint security_governance_subject_fk
    foreign key (organization_id, subject_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create index security_governance_events_org_idx
  on public.security_governance_events (organization_id, occurred_at);

create function public.record_security_retention_policy(
  p_organization_id uuid,
  p_retention_days integer,
  p_decided_on date
)
returns table (
  result_outcome text,
  deletion_executed boolean,
  trigger_disabled boolean
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  if p_organization_id is null or auth.uid() is null or not app_private.is_administrator(p_organization_id) then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  if p_retention_days is null or p_retention_days < 1 or p_retention_days > 3650
     or p_decided_on is null or p_decided_on > current_date then
    raise exception 'retention decision is not valid'
      using errcode = '22023';
  end if;
  select m.id into v_actor
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.profile_id = auth.uid()
    and m.status = 'active'
    and m.role = 'administrator'
  limit 1;
  if v_actor is null then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  insert into public.security_retention_policies (
    organization_id, retention_days, decided_on, actor_member_id
  ) values (
    p_organization_id, p_retention_days, p_decided_on, v_actor
  )
  on conflict (organization_id) do update
  set retention_days = excluded.retention_days,
      decided_on = excluded.decided_on,
      actor_member_id = excluded.actor_member_id,
      updated_at = pg_catalog.now();
  insert into public.security_governance_events (
    organization_id, event_kind, control_key, actor_member_id, detail_code
  ) values (
    p_organization_id, 'retention_decision', 'payer_operation_audit', v_actor, 'retention_recorded'
  );
  result_outcome := 'recorded';
  deletion_executed := false;
  trigger_disabled := false;
  return next;
end;
$$;

create function public.authorize_security_audit_maintenance(p_organization_id uuid)
returns table (
  result_outcome text,
  deletion_executed boolean,
  trigger_disabled boolean
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  if p_organization_id is null or auth.uid() is null or not app_private.is_administrator(p_organization_id) then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  select m.id into v_actor
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.profile_id = auth.uid()
    and m.status = 'active'
    and m.role = 'administrator'
  limit 1;
  if v_actor is null then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  insert into public.security_governance_events (
    organization_id, event_kind, control_key, actor_member_id, detail_code
  ) values (
    p_organization_id, 'maintenance_authorization', 'payer_operation_audit', v_actor, 'maintenance_authorized'
  );
  result_outcome := 'authorized';
  deletion_executed := false;
  trigger_disabled := false;
  return next;
end;
$$;

create function public.assign_security_incident_owner(
  p_organization_id uuid,
  p_owner_member_id uuid,
  p_assigned_on date
)
returns table (result_outcome text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_actor uuid;
  v_owner uuid;
begin
  if p_organization_id is null or auth.uid() is null or not app_private.is_administrator(p_organization_id) then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  if p_owner_member_id is null or p_assigned_on is null or p_assigned_on > current_date then
    raise exception 'incident owner assignment is not valid'
      using errcode = '22023';
  end if;
  select m.id into v_actor
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.profile_id = auth.uid()
    and m.status = 'active'
    and m.role = 'administrator'
  limit 1;
  select m.id into v_owner
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.id = p_owner_member_id
    and m.status = 'active'
    and m.role = 'administrator'
  limit 1;
  if v_actor is null or v_owner is null then
    raise exception 'incident owner must be an active administrator'
      using errcode = '22023';
  end if;
  insert into public.security_incident_assignments (
    organization_id, owner_member_id, assigned_on, actor_member_id
  ) values (
    p_organization_id, v_owner, p_assigned_on, v_actor
  )
  on conflict (organization_id) do update
  set owner_member_id = excluded.owner_member_id,
      assigned_on = excluded.assigned_on,
      actor_member_id = excluded.actor_member_id,
      updated_at = pg_catalog.now();
  insert into public.security_governance_events (
    organization_id, event_kind, actor_member_id, subject_member_id, detail_code
  ) values (
    p_organization_id, 'incident_owner_assignment', v_actor, v_owner, 'incident_owner_assigned'
  );
  result_outcome := 'assigned';
  return next;
end;
$$;

create function public.attest_security_control(
  p_organization_id uuid,
  p_control_key text,
  p_attested_on date,
  p_review_due_on date
)
returns table (result_outcome text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  if p_organization_id is null or auth.uid() is null or not app_private.is_administrator(p_organization_id) then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  if p_attested_on is null or p_attested_on > current_date
     or p_control_key not in (
       'business_associate_agreement',
       'security_risk_analysis',
       'workforce_training',
       'breach_assessment_procedure',
       'vendor_oversight',
       'backup_disaster_recovery',
       'storage_safeguards',
       'access_review'
     )
     or (p_control_key <> 'access_review' and p_review_due_on is not null)
     or (p_review_due_on is not null and p_review_due_on < p_attested_on) then
    raise exception 'control attestation is not valid'
      using errcode = '22023';
  end if;
  select m.id into v_actor
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.profile_id = auth.uid()
    and m.status = 'active'
    and m.role = 'administrator'
  limit 1;
  if v_actor is null then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  insert into public.security_control_attestations (
    organization_id, control_key, attested_on, review_due_on, actor_member_id
  ) values (
    p_organization_id, p_control_key, p_attested_on, p_review_due_on, v_actor
  )
  on conflict (organization_id, control_key) do update
  set attested_on = excluded.attested_on,
      review_due_on = excluded.review_due_on,
      actor_member_id = excluded.actor_member_id,
      updated_at = pg_catalog.now();
  insert into public.security_governance_events (
    organization_id, event_kind, control_key, actor_member_id, detail_code
  ) values (
    p_organization_id, 'control_attestation', p_control_key, v_actor, 'control_attested'
  );
  result_outcome := 'attested';
  return next;
end;
$$;

revoke all on function public.record_security_retention_policy(uuid, integer, date) from public, anon, authenticated, service_role;
revoke all on function public.authorize_security_audit_maintenance(uuid) from public, anon, authenticated, service_role;
revoke all on function public.assign_security_incident_owner(uuid, uuid, date) from public, anon, authenticated, service_role;
revoke all on function public.attest_security_control(uuid, text, date, date) from public, anon, authenticated, service_role;
grant execute on function public.record_security_retention_policy(uuid, integer, date) to authenticated;
grant execute on function public.authorize_security_audit_maintenance(uuid) to authenticated;
grant execute on function public.assign_security_incident_owner(uuid, uuid, date) to authenticated;
grant execute on function public.attest_security_control(uuid, text, date, date) to authenticated;

alter table public.security_retention_policies enable row level security;
alter table public.security_incident_assignments enable row level security;
alter table public.security_control_attestations enable row level security;
alter table public.security_governance_events enable row level security;

revoke all on table public.security_retention_policies from public, anon, authenticated, service_role;
revoke all on table public.security_incident_assignments from public, anon, authenticated, service_role;
revoke all on table public.security_control_attestations from public, anon, authenticated, service_role;
revoke all on table public.security_governance_events from public, anon, authenticated, service_role;

grant select, insert, update on public.security_retention_policies to authenticated;
grant select, insert, update on public.security_incident_assignments to authenticated;
grant select, insert, update on public.security_control_attestations to authenticated;
grant select, insert on public.security_governance_events to authenticated;

create policy security_retention_select_admin
on public.security_retention_policies
for select to authenticated
using (app_private.is_administrator(organization_id));

create policy security_retention_insert_admin
on public.security_retention_policies
for insert to authenticated
with check (app_private.is_administrator(organization_id));

create policy security_retention_update_admin
on public.security_retention_policies
for update to authenticated
using (app_private.is_administrator(organization_id))
with check (app_private.is_administrator(organization_id));

create policy security_incident_select_admin
on public.security_incident_assignments
for select to authenticated
using (app_private.is_administrator(organization_id));

create policy security_incident_insert_admin
on public.security_incident_assignments
for insert to authenticated
with check (app_private.is_administrator(organization_id));

create policy security_incident_update_admin
on public.security_incident_assignments
for update to authenticated
using (app_private.is_administrator(organization_id))
with check (app_private.is_administrator(organization_id));

create policy security_attestation_select_admin
on public.security_control_attestations
for select to authenticated
using (app_private.is_administrator(organization_id));

create policy security_attestation_insert_admin
on public.security_control_attestations
for insert to authenticated
with check (app_private.is_administrator(organization_id));

create policy security_attestation_update_admin
on public.security_control_attestations
for update to authenticated
using (app_private.is_administrator(organization_id))
with check (app_private.is_administrator(organization_id));

create policy security_events_select_admin
on public.security_governance_events
for select to authenticated
using (app_private.is_administrator(organization_id));

create policy security_events_insert_admin
on public.security_governance_events
for insert to authenticated
with check (app_private.is_administrator(organization_id));

create trigger security_governance_events_append_only
before update or delete on public.security_governance_events
for each row execute function app_private.reject_mutation();

create trigger security_retention_reject_org_change
before update on public.security_retention_policies
for each row execute function app_private.reject_organization_change();

create trigger security_incident_reject_org_change
before update on public.security_incident_assignments
for each row execute function app_private.reject_organization_change();

create trigger security_attestation_reject_org_change
before update on public.security_control_attestations
for each row execute function app_private.reject_organization_change();

comment on table public.security_governance_events is
  'Append-only governance trail. A maintenance authorization does not delete payer audit rows.';

comment on table public.security_retention_policies is
  'Current administrator-recorded retention period. Absence means no policy, not a default period.';
