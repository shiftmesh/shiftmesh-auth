-- Phase 3C.1: save eligibility findings on an existing VOB case.
-- Draft saves stay open. Completion marks only the eligibility checklist item.
-- This function is SECURITY INVOKER: table RLS and grants still apply.
-- It does not insert a case and does not update insurance_coverages.

create or replace function public.save_vob_eligibility(
  p_organization_id uuid,
  p_vob_case_id uuid,
  p_eligibility_status public.eligibility_status,
  p_effective_on date,
  p_termination_on date,
  p_coverage_status_text text,
  p_verification_source text,
  p_reference_number text,
  p_complete boolean
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_case record;
  v_member_id uuid;
  v_source text;
  v_wording text;
  v_reference text;
  v_checklist public.checklist_state;
begin
  if auth.uid() is null then
    raise exception 'Sign in to save eligibility' using errcode = '42501';
  end if;

  if p_complete is null then
    raise exception 'Eligibility save mode is required' using errcode = '23514';
  end if;

  -- Serialize edits for this case. Patient and coverage links stay unchanged.
  select id, organization_id, queue_status, completed_at
  into v_case
  from public.vob_cases
  where id = p_vob_case_id
    and organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'Verification case not found' using errcode = 'P0002';
  end if;

  select id into v_member_id
  from public.organization_members
  where organization_id = v_case.organization_id
    and profile_id = auth.uid()
    and status = 'active'
    and role in ('administrator', 'manager', 'vob_pa_specialist')
  limit 1;
  if v_member_id is null then
    raise exception 'Operational membership required' using errcode = '42501';
  end if;

  -- Open queue values are not_started, in_progress, and needs_review.
  -- verified and unable_to_verify are finished. completed_at closes the case
  -- even when the queue value was left open. Rejection happens before any write.
  if v_case.completed_at is not null
     or v_case.queue_status not in (
       'not_started'::public.vob_queue_status,
       'in_progress'::public.vob_queue_status,
       'needs_review'::public.vob_queue_status
     ) then
    raise exception 'Eligibility can be saved only while the verification case is open'
      using errcode = 'P0003';
  end if;

  if p_termination_on is not null
     and p_effective_on is not null
     and p_termination_on < p_effective_on then
    raise exception 'Eligibility end date is before the effective date' using errcode = '23514';
  end if;

  v_wording := nullif(btrim(coalesce(p_coverage_status_text, '')), '');
  v_source := nullif(btrim(coalesce(p_verification_source, '')), '');
  v_reference := nullif(btrim(coalesce(p_reference_number, '')), '');

  -- Status is already the eligibility_status enum. These text columns have no
  -- table length check, so the RPC bounds the values it stores.
  if pg_catalog.char_length(v_wording) > 500
     or pg_catalog.char_length(v_source) > 200
     or pg_catalog.char_length(v_reference) > 100 then
    raise exception 'Eligibility text exceeds the allowed length' using errcode = '23514';
  end if;

  if p_complete then
    if v_source is null then
      raise exception 'Verification source is required to complete eligibility'
        using errcode = 'P0001';
    end if;
    if p_eligibility_status in ('active'::public.eligibility_status, 'inactive'::public.eligibility_status)
       and p_effective_on is null then
      raise exception 'Effective date is required for an active or inactive eligibility finding'
        using errcode = 'P0001';
    end if;
    v_checklist := 'complete'::public.checklist_state;
  else
    v_checklist := 'needs_review'::public.checklist_state;
  end if;

  update public.vob_cases
  set eligibility_status = p_eligibility_status,
      eligibility_effective_on = p_effective_on,
      eligibility_termination_on = p_termination_on,
      coverage_status_text = v_wording,
      verification_source = v_source,
      eligibility_reference_number = v_reference
  where id = v_case.id
    and organization_id = v_case.organization_id;

  update public.vob_checklist_items
  set status = v_checklist
  where organization_id = v_case.organization_id
    and vob_case_id = v_case.id
    and item_code = 'eligibility';
  if not found then
    raise exception 'Eligibility checklist item not found' using errcode = 'P0002';
  end if;

  insert into public.audit_events (
    organization_id, actor_profile_id, actor_member_id,
    action, entity_type, entity_id, change_metadata
  ) values (
    v_case.organization_id, auth.uid(), v_member_id,
    'update', 'vob_cases', v_case.id,
    pg_catalog.jsonb_build_object(
      'source', case when p_complete then 'eligibility_complete' else 'eligibility_draft' end,
      'eligibility_status', p_eligibility_status::text,
      'checklist_code', 'eligibility',
      'checklist_status', v_checklist::text
    )
  );

  return v_checklist::text;
end;
$$;

revoke all on function public.save_vob_eligibility(uuid, uuid, public.eligibility_status, date, date, text, text, text, boolean) from public;
revoke all on function public.save_vob_eligibility(uuid, uuid, public.eligibility_status, date, date, text, text, text, boolean) from anon;
do $revoke_service_role$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all on function public.save_vob_eligibility(uuid, uuid, public.eligibility_status, date, date, text, text, text, boolean) from service_role';
  end if;
end;
$revoke_service_role$;
grant execute on function public.save_vob_eligibility(uuid, uuid, public.eligibility_status, date, date, text, text, text, boolean) to authenticated;
comment on function public.save_vob_eligibility(uuid, uuid, public.eligibility_status, date, date, text, text, text, boolean) is
  'Updates eligibility findings on one open VOB case. verified, unable_to_verify, and completed cases are rejected before any write. Draft leaves the checklist in needs_review. Completion marks only that checklist item and does not verify the case.';
