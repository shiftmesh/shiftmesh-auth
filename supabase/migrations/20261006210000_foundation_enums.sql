-- ShiftMesh Auth foundation.
-- Enums and private helpers. PostgreSQL 15+ supplies gen_random_uuid() in core.
-- This migration does not connect to a project and does not load credentials or PHI.

create schema if not exists app_private;

revoke all on schema app_private from public;

comment on schema app_private is
  'Private ShiftMesh helpers. Not a PostgREST API schema.';

create type public.app_role as enum (
  'administrator',
  'manager',
  'vob_pa_specialist',
  'scheduler'
);

create type public.member_status as enum (
  'invited',
  'active',
  'deactivated'
);

create type public.eligibility_status as enum (
  'active',
  'inactive',
  'pending',
  'unable_to_verify'
);

create type public.requirement_answer as enum (
  'yes',
  'no',
  'unknown'
);

create type public.vob_queue_status as enum (
  'not_started',
  'in_progress',
  'needs_review',
  'verified',
  'unable_to_verify'
);

create type public.vob_review_outcome as enum (
  'ready_to_complete',
  'needs_review',
  'blocked'
);

create type public.verification_method as enum (
  'payer_portal',
  'phone',
  'electronic_eligibility',
  'other'
);

create type public.network_status as enum (
  'in_network',
  'out_of_network',
  'unknown'
);

create type public.service_coverage as enum (
  'covered',
  'not_covered',
  'requires_review'
);

create type public.checklist_state as enum (
  'complete',
  'missing',
  'needs_review'
);

create type public.pa_queue_status as enum (
  'documentation_required',
  'ready_for_review',
  'ready_for_submission',
  'submitted',
  'payer_review',
  'additional_information_requested',
  'approved',
  'partial_approval',
  'denied',
  'expiring_soon',
  'expired',
  'reauthorization_needed'
);

create type public.pa_doc_status as enum (
  'complete',
  'missing',
  'not_required'
);

create type public.pa_review_status as enum (
  'not_started',
  'in_review',
  'complete'
);

create type public.pa_decision_kind as enum (
  'none',
  'approved',
  'partial_approval',
  'denied'
);

create type public.workflow_block_reason as enum (
  'inactive_coverage',
  'unable_to_verify',
  'documentation_incomplete',
  'human_review_required'
);

create type public.action_priority as enum (
  'critical',
  'urgent',
  'high',
  'normal'
);

create type public.action_source as enum (
  'vob',
  'prior_authorization',
  'patient',
  'general'
);

create type public.action_status as enum (
  'open',
  'completed',
  'cancelled'
);

create type public.notification_kind as enum (
  'critical',
  'overdue',
  'expiration',
  'low_unit',
  'additional_information',
  'denial',
  'general'
);

create type public.audit_action as enum (
  'insert',
  'update',
  'delete',
  'view',
  'status_change'
);

comment on type public.requirement_answer is
  'yes, no, and unknown are distinct. Nothing in this schema writes no in place of unknown.';

comment on type public.eligibility_status is
  'unable_to_verify is a human-review state. It is not inactive.';

comment on type public.workflow_block_reason is
  'Explanation only. Eligibility columns are the authorization gate.';

create function app_private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

create function app_private.reject_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name
    using errcode = '55000';
end;
$$;

create function app_private.reject_organization_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'organization_id cannot move between tenants'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create function app_private.mask_identifier(p_value text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when p_value is null or p_value = '' then null
    when pg_catalog.char_length(p_value) <= 4 then pg_catalog.repeat('•', pg_catalog.char_length(p_value))
    else pg_catalog.repeat('•', pg_catalog.char_length(p_value) - 4) || pg_catalog.right(p_value, 4)
  end;
$$;

comment on function app_private.mask_identifier(text) is
  'Scheduler mask. Values of four characters or fewer are fully masked so the mask is not the whole identifier.';

revoke all on function app_private.touch_updated_at() from public;
revoke all on function app_private.reject_mutation() from public;
revoke all on function app_private.reject_organization_change() from public;
revoke all on function app_private.mask_identifier(text) from public;
