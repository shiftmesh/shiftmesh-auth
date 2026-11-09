-- Bounded workflow health sweep. It does not start a worker, enqueue a stage,
-- or approve treatment. It is not applied to a hosted database.

alter table public.workflow_rule_events
  drop constraint workflow_rule_events_action_check;

alter table public.workflow_rule_events
  add constraint workflow_rule_events_action_check check (
    action in (
      'evaluated',
      'automated_recovery',
      'blocked_recovery',
      'health_detected',
      'health_recovered',
      'health_exhausted',
      'health_escalated'
    )
  );

alter table public.workflow_rule_events
  drop constraint workflow_rule_events_detail_check;

alter table public.workflow_rule_events
  add constraint workflow_rule_events_detail_check check (
    detail in (
      'not_payer_verified',
      'transient',
      'stale_or_invalid',
      'lease_held',
      'stalled_lease',
      'retry_window',
      'retry_limit',
      'evidence_blocked'
    )
  );

create function public.sweep_workflow_health(
  p_organization_id uuid,
  p_limit integer
)
returns table (
  result_recovered integer,
  result_escalated integer,
  result_exhausted integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_job public.workflow_jobs%rowtype;
  v_correction public.workflow_corrections%rowtype;
  v_block text;
  v_limit integer;
  v_target text;
  v_detail text;
  v_updated integer;
  v_recovered integer := 0;
  v_escalated integer := 0;
  v_exhausted integer := 0;
begin
  if p_organization_id is null
     or auth.uid() is null
     or app_private.is_administrator(p_organization_id) is distinct from true then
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
  v_limit := least(greatest(coalesce(p_limit, 25), 1), 25);

  for v_job in
    select *
    from public.workflow_jobs
    where organization_id = p_organization_id
      and (
        (
          state = 'running'
          and (lease_expires_at is null or lease_expires_at <= pg_catalog.now())
        )
        or (
          state = 'retry_wait'
          and failure_category = 'transient'
          and (next_attempt_at is null or next_attempt_at <= pg_catalog.now())
        )
      )
    order by id
    limit v_limit
    for update skip locked
  loop
    v_block := null;
    select * into v_correction
    from public.workflow_corrections
    where organization_id = p_organization_id
      and case_anchor = v_job.case_anchor
    order by seq desc
    limit 1;
    if v_correction.id is not null and v_correction.correction_kind <> 'transient_cleared' then
      select rule.block_category into v_block
      from app_private.evaluate_workflow_rule(
        v_job.stage,
        v_correction.eligibility,
        v_correction.documentation,
        v_correction.reauthorization_recorded,
        v_correction.correction_kind
      ) rule;
    end if;

    if v_job.state = 'retry_wait' and v_job.attempt_count >= 3 then
      update public.workflow_jobs
      set state = 'failed',
          outcome_code = 'retry_exhausted',
          failure_category = 'retry_exhausted',
          lease_token = null,
          lease_owner_member_id = null,
          lease_expires_at = null,
          next_attempt_at = null,
          updated_at = pg_catalog.now()
      where id = v_job.id
        and state = 'retry_wait'
        and attempt_count >= 3;
      get diagnostics v_updated = row_count;
      if v_updated = 1 then
        insert into public.workflow_rule_events (
          organization_id, workflow_job_id, case_anchor, rule_version, action, detail, actor_member_id
        ) values (
          p_organization_id, v_job.id, coalesce(v_job.case_anchor, 'unknown'),
          app_private.workflow_rule_version(), 'health_exhausted', 'retry_limit', v_actor
        );
        v_exhausted := v_exhausted + 1;
      end if;
    elsif v_block is not null then
      update public.workflow_jobs
      set state = 'needs_review',
          failure_category = v_block,
          lease_token = null,
          lease_owner_member_id = null,
          lease_expires_at = null,
          next_attempt_at = null,
          updated_at = pg_catalog.now()
      where id = v_job.id
        and state = v_job.state;
      get diagnostics v_updated = row_count;
      if v_updated = 1 then
        insert into public.workflow_rule_events (
          organization_id, workflow_job_id, case_anchor, rule_version, action, detail, actor_member_id
        ) values (
          p_organization_id, v_job.id, coalesce(v_job.case_anchor, 'unknown'),
          app_private.workflow_rule_version(), 'health_escalated', 'evidence_blocked', v_actor
        );
        v_escalated := v_escalated + 1;
      end if;
    else
      if v_job.next_attempt_at is not null and v_job.next_attempt_at > pg_catalog.now() then
        v_target := 'retry_wait';
      else
        v_target := 'pending';
      end if;
      v_detail := case when v_job.state = 'running' then 'stalled_lease' else 'retry_window' end;
      update public.workflow_jobs
      set state = v_target,
          lease_token = null,
          lease_owner_member_id = null,
          lease_expires_at = null,
          next_attempt_at = case when v_target = 'pending' then null else next_attempt_at end,
          updated_at = pg_catalog.now()
      where id = v_job.id
        and state = v_job.state
        and (
          v_job.state <> 'running'
          or lease_expires_at is null
          or lease_expires_at <= pg_catalog.now()
        );
      get diagnostics v_updated = row_count;
      if v_updated = 1 then
        insert into public.workflow_rule_events (
          organization_id, workflow_job_id, case_anchor, rule_version, action, detail, actor_member_id
        ) values
          (
            p_organization_id, v_job.id, coalesce(v_job.case_anchor, 'unknown'),
            app_private.workflow_rule_version(), 'health_detected', v_detail, v_actor
          ),
          (
            p_organization_id, v_job.id, coalesce(v_job.case_anchor, 'unknown'),
            app_private.workflow_rule_version(), 'health_recovered', v_detail, v_actor
          );
        v_recovered := v_recovered + 1;
      end if;
    end if;
  end loop;

  result_recovered := v_recovered;
  result_escalated := v_escalated;
  result_exhausted := v_exhausted;
  return next;
end;
$$;

revoke all on function public.sweep_workflow_health(uuid, integer)
  from public, anon, authenticated, service_role, workflow_worker;
grant execute on function public.sweep_workflow_health(uuid, integer) to authenticated;

comment on function public.sweep_workflow_health(uuid, integer) is
  'Recovers at most 25 expired technical jobs for one organization. A live lease is not changed. Evidence and clinical blocks are not cleared.';
