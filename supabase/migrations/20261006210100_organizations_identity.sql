-- Organizations, Supabase Auth profiles, membership, settings, and code counters.
-- Role authority is organization_members. Auth user metadata is not read for authorization.

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  display_name text not null,
  time_zone text not null default 'America/Chicago',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organizations_name_not_blank check (length(btrim(name)) > 0),
  constraint organizations_display_name_not_blank check (length(btrim(display_name)) > 0),
  constraint organizations_time_zone_not_blank check (length(btrim(time_zone)) > 0)
);

create trigger organizations_touch_updated_at
before update on public.organizations
for each row execute function app_private.touch_updated_at();

create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  display_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_display_name_not_blank check (length(btrim(display_name)) > 0)
);

create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function app_private.touch_updated_at();

comment on table public.profiles is
  'Staff profile. id references auth.users.id. Role is not stored here.';

create table public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  profile_id uuid not null references public.profiles (id) on delete restrict,
  role public.app_role not null,
  status public.member_status not null default 'invited',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_members_org_id_unique unique (organization_id, id),
  constraint organization_members_profile_unique unique (organization_id, profile_id)
);

create index organization_members_profile_idx
  on public.organization_members (profile_id);

create trigger organization_members_touch_updated_at
before update on public.organization_members
for each row execute function app_private.touch_updated_at();

create trigger organization_members_reject_org_change
before update on public.organization_members
for each row execute function app_private.reject_organization_change();

comment on table public.organization_members is
  'Authoritative tenant membership and role. Do not read app role from JWT user metadata.';

create table public.organization_settings (
  organization_id uuid primary key references public.organizations (id) on delete restrict,
  default_owner_member_id uuid,
  vob_follow_up_interval text not null default '1 business day',
  unable_to_verify_escalation text not null default 'Same business day',
  require_human_review_when_unknown boolean not null default true,
  inactive_coverage_blocks_workflow boolean not null default true,
  payer_follow_up_days integer not null default 3,
  low_unit_threshold integer not null default 3,
  expiration_upcoming_days integer not null default 14,
  expiration_high_days integer not null default 7,
  expiration_urgent_days integer not null default 3,
  require_documentation_before_submission boolean not null default true,
  require_human_review_before_submission boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint organization_settings_follow_up_days check (payer_follow_up_days > 0),
  constraint organization_settings_low_units check (low_unit_threshold >= 0),
  constraint organization_settings_expiration_windows check (
    expiration_urgent_days >= 0
    and expiration_high_days >= expiration_urgent_days
    and expiration_upcoming_days >= expiration_high_days
  ),
  constraint organization_settings_default_owner_fk
    foreign key (organization_id, default_owner_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create trigger organization_settings_touch_updated_at
before update on public.organization_settings
for each row execute function app_private.touch_updated_at();

comment on column public.organization_settings.require_human_review_when_unknown is
  'Extra review preference. It cannot turn unknown into no and cannot waive the unknown progression rule.';

comment on column public.organization_settings.inactive_coverage_blocks_workflow is
  'When true, inactive eligibility on the linked coverage or VOB blocks authorization progression.';

create table public.organization_counters (
  organization_id uuid not null references public.organizations (id) on delete restrict,
  series text not null,
  prefix text not null,
  next_value integer not null,
  primary key (organization_id, series),
  constraint organization_counters_series_prefix check (
    (series = 'patient' and prefix = 'SM')
    or (series = 'vob' and prefix = 'VOB')
    or (series = 'prior_authorization' and prefix = 'PA')
  ),
  constraint organization_counters_next_value_positive check (next_value > 0)
);

comment on table public.organization_counters is
  'Per-organization code sequences. Allocation updates next_value. It does not use max(code) + 1.';

create function app_private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), 'New user')
  );
  return new;
end;
$$;

comment on function app_private.handle_new_user() is
  'Creates a profile for a new auth user. Does not copy a role from auth metadata.';

create trigger on_auth_user_created
after insert on auth.users
for each row execute function app_private.handle_new_user();

create function app_private.bootstrap_organization()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.organization_settings (organization_id)
  values (new.id);

  insert into public.organization_counters (organization_id, series, prefix, next_value)
  values
    (new.id, 'patient', 'SM', 1001),
    (new.id, 'vob', 'VOB', 1001),
    (new.id, 'prior_authorization', 'PA', 1001);

  if auth.uid() is not null then
    insert into public.organization_members (organization_id, profile_id, role, status)
    values (new.id, auth.uid(), 'administrator', 'active');
  end if;

  return new;
end;
$$;

comment on function app_private.bootstrap_organization() is
  'Creates settings and counters. When a signed-in user creates the organization, that user becomes its administrator.';

create trigger organizations_bootstrap
after insert on public.organizations
for each row execute function app_private.bootstrap_organization();

create function app_private.current_member_role(p_organization_id uuid)
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.profile_id = auth.uid()
    and m.status = 'active'
  limit 1;
$$;

create function app_private.is_active_member(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.current_member_role(p_organization_id) is not null;
$$;

create function app_private.is_operational(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.current_member_role(p_organization_id) in (
    'administrator'::public.app_role,
    'manager'::public.app_role,
    'vob_pa_specialist'::public.app_role
  );
$$;

create function app_private.is_administrator(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.current_member_role(p_organization_id) = 'administrator'::public.app_role;
$$;

revoke all on function app_private.handle_new_user() from public;
revoke all on function app_private.bootstrap_organization() from public;
revoke all on function app_private.current_member_role(uuid) from public;
revoke all on function app_private.is_active_member(uuid) from public;
revoke all on function app_private.is_operational(uuid) from public;
revoke all on function app_private.is_administrator(uuid) from public;
