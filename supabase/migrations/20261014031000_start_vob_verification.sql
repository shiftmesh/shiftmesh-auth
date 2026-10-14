-- Phase 3B: atomically start the first verification episode for a current policy.
-- Apply to fictional development project only after migration review.
-- This function is SECURITY INVOKER: table RLS and grants still apply.
create or replace function public.start_vob_verification(p_coverage_id uuid, p_organization_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_coverage record;
  v_member_id uuid;
  v_case_id uuid;
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to start verification' using errcode = '42501';
  end if;

  -- Serialize requests for this policy; this also guards concurrent clicks.
  select id, organization_id, patient_id, coverage_rank, eligibility_status
  into v_coverage
  from public.insurance_coverages
  where id = p_coverage_id
    and organization_id = p_organization_id
    and coverage_rank in (1, 2)
    and superseded_at is null
  for update;
  if not found then
    raise exception 'Current insurance policy not found' using errcode = 'P0002';
  end if;

  select id into v_member_id
  from public.organization_members
  where organization_id = v_coverage.organization_id
    and profile_id = auth.uid()
    and status = 'active'
    and role in ('administrator', 'manager', 'vob_pa_specialist')
  limit 1;
  if v_member_id is null then
    raise exception 'Operational membership required' using errcode = '42501';
  end if;

  -- Phase 3B starts the first episode only; subsequent verification
  -- episodes require a separate explicit lifecycle/reverification design.
  select vob_code into v_code
  from public.vob_cases
  where organization_id = v_coverage.organization_id
    and coverage_id = v_coverage.id
  order by opened_at desc, vob_code desc
  limit 1;
  if v_code is not null then
    return v_code;
  end if;

  insert into public.vob_cases (
    organization_id, vob_code, patient_id, coverage_id, queue_status,
    current_stage, priority, eligibility_status, created_by_member_id
  ) values (
    v_coverage.organization_id, '', v_coverage.patient_id, v_coverage.id,
    'in_progress', 1, 'normal', v_coverage.eligibility_status, v_member_id
  ) returning id, vob_code into v_case_id, v_code;

  insert into public.vob_checklist_items
    (organization_id, vob_case_id, item_code, label, status, sort_order)
  values
    (v_coverage.organization_id, v_case_id, 'eligibility', 'Verify eligibility', 'missing', 1),
    (v_coverage.organization_id, v_case_id, 'benefits', 'Verify benefits', 'missing', 2),
    (v_coverage.organization_id, v_case_id, 'pa-requirement', 'Determine prior authorization requirement', 'missing', 3),
    (v_coverage.organization_id, v_case_id, 'evidence', 'Record verification evidence', 'missing', 4),
    (v_coverage.organization_id, v_case_id, 'review', 'Review verification', 'missing', 5);

  insert into public.audit_events (
    organization_id, actor_profile_id, actor_member_id,
    action, entity_type, entity_id, change_metadata
  ) values (
    v_coverage.organization_id, auth.uid(), v_member_id,
    'insert', 'vob_cases', v_case_id,
    pg_catalog.jsonb_build_object(
      'source', 'start_verification',
      'queue_status', 'in_progress',
      'current_stage', 1,
      'priority', 'normal',
      'eligibility_status', v_coverage.eligibility_status::text,
      'checklist_codes', pg_catalog.jsonb_build_array(
        'eligibility', 'benefits', 'pa-requirement', 'evidence', 'review'
      )
    )
  );

  return v_code;
end;
$$;

revoke all on function public.start_vob_verification(uuid, uuid) from public;
revoke all on function public.start_vob_verification(uuid, uuid) from anon;
do $revoke_service_role$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all on function public.start_vob_verification(uuid, uuid) from service_role';
  end if;
end;
$revoke_service_role$;
grant execute on function public.start_vob_verification(uuid, uuid) to authenticated;
comment on function public.start_vob_verification(uuid, uuid) is
  'Atomic, RLS-enforced first VOB episode creation for a current coverage; repeated requests return the existing case.';
