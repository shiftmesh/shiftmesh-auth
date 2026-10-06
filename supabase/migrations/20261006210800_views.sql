-- Derived balances and scheduler least-privilege views.
-- Remaining units are calculated. They are not editable columns.
-- Scheduler views run as the owner, so the membership predicate inside each view is mandatory.

create view public.pa_utilization_balances
with (security_barrier = true, security_invoker = true)
as
select
  u.organization_id,
  u.prior_authorization_case_id,
  u.used_units,
  coalesce(d.approved_units, 0) as authorized_units,
  coalesce(d.approved_units, 0) - u.used_units as remaining_units
from public.pa_utilization u
left join public.pa_decisions d
  on d.organization_id = u.organization_id
 and d.prior_authorization_case_id = u.prior_authorization_case_id
 and d.superseded_at is null;

comment on view public.pa_utilization_balances is
  'authorized_units comes from the current decision. remaining_units is approved minus used.';

create view public.vob_benefit_balances
with (security_barrier = true, security_invoker = true)
as
select
  v.organization_id,
  v.id as vob_case_id,
  v.deductible_amount,
  v.deductible_met_amount,
  case
    when v.deductible_amount is null or v.deductible_met_amount is null then null
    else v.deductible_amount - v.deductible_met_amount
  end as deductible_remaining_amount,
  v.oop_maximum_amount,
  v.oop_met_amount,
  case
    when v.oop_maximum_amount is null or v.oop_met_amount is null then null
    else v.oop_maximum_amount - v.oop_met_amount
  end as oop_remaining_amount
from public.vob_cases v;

comment on view public.vob_benefit_balances is
  'Deductible and out-of-pocket remainders. Null when either input was not verified.';

create view public.scheduler_coverage_summary
with (security_barrier = true, security_invoker = false)
as
select
  c.organization_id,
  c.id as coverage_id,
  c.patient_id,
  p.patient_code,
  p.display_name,
  p.program,
  c.payer_name,
  c.plan_type,
  c.coverage_rank,
  c.eligibility_status,
  c.effective_on,
  c.termination_on,
  app_private.mask_identifier(c.member_id) as member_id_masked,
  app_private.mask_identifier(c.group_number) as group_number_masked
from public.insurance_coverages c
join public.patients p
  on p.id = c.patient_id
 and p.organization_id = c.organization_id
join public.organization_members m
  on m.organization_id = c.organization_id
 and m.profile_id = auth.uid()
 and m.status = 'active'
 and m.role = 'scheduler';

comment on view public.scheduler_coverage_summary is
  'Scheduler coverage status. Full member_id and group_number are not in the result. Rows are limited to organizations where auth.uid() is an active scheduler.';

create view public.scheduler_authorization_summary
with (security_barrier = true, security_invoker = false)
as
select
  a.organization_id,
  a.id as prior_authorization_case_id,
  a.case_code,
  a.patient_id,
  p.patient_code,
  p.display_name,
  a.service_name,
  a.queue_status,
  c.eligibility_status as coverage_eligibility_status,
  v.eligibility_status as vob_eligibility_status,
  d.kind as decision_kind,
  d.expiration_on,
  coalesce(d.approved_units, 0) as authorized_units,
  coalesce(u.used_units, 0) as used_units,
  coalesce(d.approved_units, 0) - coalesce(u.used_units, 0) as remaining_units
from public.prior_authorization_cases a
join public.patients p
  on p.id = a.patient_id
 and p.organization_id = a.organization_id
join public.insurance_coverages c
  on c.id = a.coverage_id
 and c.organization_id = a.organization_id
left join public.vob_cases v
  on v.id = a.vob_case_id
 and v.organization_id = a.organization_id
left join public.pa_decisions d
  on d.prior_authorization_case_id = a.id
 and d.organization_id = a.organization_id
 and d.superseded_at is null
left join public.pa_utilization u
  on u.prior_authorization_case_id = a.id
 and u.organization_id = a.organization_id
join public.organization_members m
  on m.organization_id = a.organization_id
 and m.profile_id = auth.uid()
 and m.status = 'active'
 and m.role = 'scheduler';

comment on view public.scheduler_authorization_summary is
  'Scheduler authorization status. Authorization numbers, payer references, confirmation numbers, and notes are omitted.';
