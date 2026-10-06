-- Staff action items, in-app notifications, and notification preferences.
-- Preferences and notification rows are different tables.

create table public.action_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  source_type public.action_source not null,
  patient_id uuid,
  vob_case_id uuid,
  prior_authorization_case_id uuid,
  issue text not null,
  next_action text not null,
  priority public.action_priority not null,
  owner_member_id uuid,
  due_on date,
  status public.action_status not null default 'open',
  completed_at timestamptz,
  completed_by_member_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint action_items_org_id_unique unique (organization_id, id),
  constraint action_items_issue_not_blank check (length(btrim(issue)) > 0),
  constraint action_items_next_action_not_blank check (length(btrim(next_action)) > 0),
  constraint action_items_source_reference check (
    (source_type = 'vob' and vob_case_id is not null)
    or (source_type = 'prior_authorization' and prior_authorization_case_id is not null)
    or (source_type = 'patient' and patient_id is not null)
    or source_type = 'general'
  ),
  constraint action_items_completion check (
    (
      status = 'completed'
      and completed_at is not null
    )
    or (
      status <> 'completed'
      and completed_at is null
    )
  ),
  constraint action_items_patient_fk
    foreign key (organization_id, patient_id)
    references public.patients (organization_id, id)
    on delete restrict,
  constraint action_items_vob_fk
    foreign key (organization_id, vob_case_id)
    references public.vob_cases (organization_id, id)
    on delete restrict,
  constraint action_items_pa_fk
    foreign key (organization_id, prior_authorization_case_id)
    references public.prior_authorization_cases (organization_id, id)
    on delete restrict,
  constraint action_items_owner_fk
    foreign key (organization_id, owner_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint action_items_completed_by_fk
    foreign key (organization_id, completed_by_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create index action_items_work_queue_idx
  on public.action_items (organization_id, status, due_on);

create trigger action_items_touch_updated_at
before update on public.action_items
for each row execute function app_private.touch_updated_at();

create trigger action_items_reject_org_change
before update on public.action_items
for each row execute function app_private.reject_organization_change();

create table public.notification_preferences (
  organization_member_id uuid not null,
  organization_id uuid not null,
  in_app boolean not null default true,
  critical boolean not null default true,
  overdue boolean not null default true,
  expiration boolean not null default true,
  low_unit boolean not null default true,
  additional_information boolean not null default true,
  denial boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint notification_preferences_pkey primary key (organization_member_id),
  constraint notification_preferences_member_unique unique (organization_id, organization_member_id),
  constraint notification_preferences_member_fk
    foreign key (organization_id, organization_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create trigger notification_preferences_touch_updated_at
before update on public.notification_preferences
for each row execute function app_private.touch_updated_at();

create trigger notification_preferences_reject_org_change
before update on public.notification_preferences
for each row execute function app_private.reject_organization_change();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  recipient_member_id uuid not null,
  kind public.notification_kind not null,
  title text not null,
  body text not null,
  entity_type text,
  entity_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_title_not_blank check (length(btrim(title)) > 0),
  constraint notifications_body_not_blank check (length(btrim(body)) > 0),
  constraint notifications_recipient_fk
    foreign key (organization_id, recipient_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create index notifications_recipient_idx
  on public.notifications (organization_id, recipient_member_id, read_at);

create trigger notifications_reject_org_change
before update on public.notifications
for each row execute function app_private.reject_organization_change();

comment on table public.notifications is
  'In-app notification events. Preference flags live on notification_preferences.';

create function app_private.create_notification_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notification_preferences (organization_member_id, organization_id)
  values (new.id, new.organization_id);
  return new;
end;
$$;

create trigger organization_members_notification_preferences
after insert on public.organization_members
for each row execute function app_private.create_notification_preferences();

revoke all on function app_private.create_notification_preferences() from public;
