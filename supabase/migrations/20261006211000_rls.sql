-- Tenant isolation.
-- Authenticated access is limited to active organization_members rows.
-- App role comes from organization_members, not from JWT user metadata.
-- Scheduler has no policy on insurance_coverages, so full member_id and group_number are not readable there.
-- The table owner and any BYPASSRLS role are not client roles. No policy grants a service-role bypass.

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.organization_members enable row level security;
alter table public.organization_settings enable row level security;
alter table public.organization_counters enable row level security;
alter table public.patients enable row level security;
alter table public.insurance_coverages enable row level security;
alter table public.vob_cases enable row level security;
alter table public.vob_checklist_items enable row level security;
alter table public.vob_verification_evidence enable row level security;
alter table public.prior_authorization_cases enable row level security;
alter table public.pa_document_items enable row level security;
alter table public.pa_decisions enable row level security;
alter table public.pa_utilization enable row level security;
alter table public.action_items enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_events enable row level security;

revoke all on all tables in schema public from public;
revoke all on all functions in schema public from public;
revoke all on all sequences in schema public from public;

do $grants$
declare
  v_table text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    for v_table in
      select tablename from pg_tables where schemaname = 'public'
    loop
      execute format('revoke all on table public.%I from anon', v_table);
    end loop;
    for v_table in
      select viewname from pg_views where schemaname = 'public'
    loop
      execute format('revoke all on table public.%I from anon', v_table);
    end loop;
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    for v_table in
      select tablename from pg_tables where schemaname = 'public'
    loop
      execute format('revoke all on table public.%I from service_role', v_table);
    end loop;
    for v_table in
      select viewname from pg_views where schemaname = 'public'
    loop
      execute format('revoke all on table public.%I from service_role', v_table);
    end loop;
  end if;

  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    for v_table in
      select tablename from pg_tables where schemaname = 'public'
    loop
      execute format('revoke all on table public.%I from authenticated', v_table);
    end loop;
  end if;
end;
$grants$;

grant select, insert, update on public.organizations to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.organization_members to authenticated;
grant select, update on public.organization_settings to authenticated;
grant select on public.organization_counters to authenticated;
grant select, insert, update on public.patients to authenticated;
grant select, insert, update on public.insurance_coverages to authenticated;
grant select, insert, update on public.vob_cases to authenticated;
grant select, insert, update on public.vob_checklist_items to authenticated;
grant select, insert on public.vob_verification_evidence to authenticated;
grant select, insert, update on public.prior_authorization_cases to authenticated;
grant select, insert, update on public.pa_document_items to authenticated;
grant select, insert, update on public.pa_decisions to authenticated;
grant select, insert, update on public.pa_utilization to authenticated;
grant select, insert, update on public.action_items to authenticated;
grant select, update on public.notification_preferences to authenticated;
grant select, insert, update on public.notifications to authenticated;
grant select, insert on public.audit_events to authenticated;

grant select on public.pa_utilization_balances to authenticated;
grant select on public.vob_benefit_balances to authenticated;
grant select on public.scheduler_coverage_summary to authenticated;
grant select on public.scheduler_authorization_summary to authenticated;

grant usage on schema app_private to authenticated;
grant execute on function app_private.current_member_role(uuid) to authenticated;
grant execute on function app_private.is_active_member(uuid) to authenticated;
grant execute on function app_private.is_operational(uuid) to authenticated;
grant execute on function app_private.is_administrator(uuid) to authenticated;
grant execute on function app_private.mask_identifier(text) to authenticated;
grant execute on function app_private.touch_updated_at() to authenticated;
grant execute on function app_private.reject_mutation() to authenticated;
grant execute on function app_private.reject_organization_change() to authenticated;
grant execute on function app_private.protect_coverage_identity() to authenticated;
grant execute on function app_private.assert_vob_coverage_patient() to authenticated;
grant execute on function app_private.assign_patient_code() to authenticated;
grant execute on function app_private.assign_vob_code() to authenticated;
grant execute on function app_private.assign_case_code() to authenticated;
grant execute on function app_private.bootstrap_organization() to authenticated;
grant execute on function app_private.create_notification_preferences() to authenticated;
grant execute on function app_private.sanitize_audit_event() to authenticated;
grant execute on function app_private.enforce_authorization_progression() to authenticated;
grant execute on function app_private.assert_authorization_links() to authenticated;
grant execute on function app_private.protect_decision_history() to authenticated;
grant execute on function app_private.supersede_current_decision() to authenticated;
grant execute on function app_private.assert_used_within_approved() to authenticated;
grant execute on function app_private.initialize_authorization_case() to authenticated;
grant execute on function app_private.assert_action_source_links() to authenticated;

do $auth_admin$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function app_private.handle_new_user() to supabase_auth_admin;
  end if;
end;
$auth_admin$;

create policy organizations_select_member
on public.organizations
for select
to authenticated
using (app_private.is_active_member(id));

create policy organizations_insert_authenticated
on public.organizations
for insert
to authenticated
with check (auth.uid() is not null);

create policy organizations_update_administrator
on public.organizations
for update
to authenticated
using (app_private.is_administrator(id))
with check (app_private.is_administrator(id));

create policy profiles_select_self_or_coworker
on public.profiles
for select
to authenticated
using (
  id = auth.uid()
  or exists (
    select 1
    from public.organization_members mine
    join public.organization_members theirs
      on theirs.organization_id = mine.organization_id
    where mine.profile_id = auth.uid()
      and mine.status = 'active'
      and theirs.profile_id = profiles.id
      and theirs.status = 'active'
  )
);

create policy profiles_update_self
on public.profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

create policy organization_members_select_member
on public.organization_members
for select
to authenticated
using (app_private.is_active_member(organization_id));

create policy organization_members_insert_administrator
on public.organization_members
for insert
to authenticated
with check (app_private.is_administrator(organization_id));

create policy organization_members_update_administrator
on public.organization_members
for update
to authenticated
using (app_private.is_administrator(organization_id))
with check (app_private.is_administrator(organization_id));

create policy organization_settings_select_member
on public.organization_settings
for select
to authenticated
using (app_private.is_active_member(organization_id));

create policy organization_settings_update_administrator
on public.organization_settings
for update
to authenticated
using (app_private.is_administrator(organization_id))
with check (app_private.is_administrator(organization_id));

create policy organization_counters_select_administrator
on public.organization_counters
for select
to authenticated
using (app_private.is_administrator(organization_id));

create policy patients_select_operational
on public.patients
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy patients_insert_operational
on public.patients
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy patients_update_operational
on public.patients
for update
to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id));

create policy insurance_coverages_select_operational
on public.insurance_coverages
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy insurance_coverages_insert_operational
on public.insurance_coverages
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy insurance_coverages_update_operational
on public.insurance_coverages
for update
to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id));

comment on policy insurance_coverages_select_operational on public.insurance_coverages is
  'Scheduler is excluded. Full member_id and group_number are not selected by that role.';

create policy vob_cases_select_operational
on public.vob_cases
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy vob_cases_insert_operational
on public.vob_cases
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy vob_cases_update_operational
on public.vob_cases
for update
to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id));

create policy vob_checklist_items_select_operational
on public.vob_checklist_items
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy vob_checklist_items_insert_operational
on public.vob_checklist_items
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy vob_checklist_items_update_operational
on public.vob_checklist_items
for update
to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id));

create policy vob_verification_evidence_select_operational
on public.vob_verification_evidence
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy vob_verification_evidence_insert_operational
on public.vob_verification_evidence
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy prior_authorization_cases_select_operational
on public.prior_authorization_cases
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy prior_authorization_cases_insert_operational
on public.prior_authorization_cases
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy prior_authorization_cases_update_operational
on public.prior_authorization_cases
for update
to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id));

create policy pa_document_items_select_operational
on public.pa_document_items
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy pa_document_items_insert_operational
on public.pa_document_items
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy pa_document_items_update_operational
on public.pa_document_items
for update
to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id));

create policy pa_decisions_select_operational
on public.pa_decisions
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy pa_decisions_insert_operational
on public.pa_decisions
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy pa_decisions_update_operational
on public.pa_decisions
for update
to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id));

create policy pa_utilization_select_operational
on public.pa_utilization
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy pa_utilization_insert_operational
on public.pa_utilization
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy pa_utilization_update_operational
on public.pa_utilization
for update
to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id));

create policy action_items_select_operational
on public.action_items
for select
to authenticated
using (app_private.is_operational(organization_id));

create policy action_items_insert_operational
on public.action_items
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy action_items_update_operational
on public.action_items
for update
to authenticated
using (app_private.is_operational(organization_id))
with check (app_private.is_operational(organization_id));

create policy notification_preferences_select_owner_or_admin
on public.notification_preferences
for select
to authenticated
using (
  app_private.is_administrator(organization_id)
  or exists (
    select 1
    from public.organization_members m
    where m.id = notification_preferences.organization_member_id
      and m.organization_id = notification_preferences.organization_id
      and m.profile_id = auth.uid()
      and m.status = 'active'
  )
);

create policy notification_preferences_update_owner
on public.notification_preferences
for update
to authenticated
using (
  exists (
    select 1
    from public.organization_members m
    where m.id = notification_preferences.organization_member_id
      and m.organization_id = notification_preferences.organization_id
      and m.profile_id = auth.uid()
      and m.status = 'active'
  )
)
with check (
  exists (
    select 1
    from public.organization_members m
    where m.id = notification_preferences.organization_member_id
      and m.organization_id = notification_preferences.organization_id
      and m.profile_id = auth.uid()
      and m.status = 'active'
  )
);

create policy notifications_select_recipient
on public.notifications
for select
to authenticated
using (
  exists (
    select 1
    from public.organization_members m
    where m.id = notifications.recipient_member_id
      and m.organization_id = notifications.organization_id
      and m.profile_id = auth.uid()
      and m.status = 'active'
  )
);

create policy notifications_insert_operational
on public.notifications
for insert
to authenticated
with check (app_private.is_operational(organization_id));

create policy notifications_update_recipient
on public.notifications
for update
to authenticated
using (
  exists (
    select 1
    from public.organization_members m
    where m.id = notifications.recipient_member_id
      and m.organization_id = notifications.organization_id
      and m.profile_id = auth.uid()
      and m.status = 'active'
  )
)
with check (
  exists (
    select 1
    from public.organization_members m
    where m.id = notifications.recipient_member_id
      and m.organization_id = notifications.organization_id
      and m.profile_id = auth.uid()
      and m.status = 'active'
  )
);

create policy audit_events_select_member
on public.audit_events
for select
to authenticated
using (app_private.is_active_member(organization_id));

create policy audit_events_insert_member
on public.audit_events
for insert
to authenticated
with check (app_private.is_active_member(organization_id));
