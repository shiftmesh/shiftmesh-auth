-- Fictional insurance coverage for the existing ShiftMesh Auth Demo patients.
-- Development data only. Invented payer names and fictional member identifiers.
-- No real payer, member, group, or patient information.
--
-- This is a manual script. It is not a migration and it is not wired to supabase start.
-- Run it in the Supabase SQL editor as the table owner after review.
-- Do not run it from the Next.js app, and do not use a service-role key.
--
-- The script inserts coverage rows only. It does not update or delete patients,
-- coverage rows, organization counters, policies, or schema.
-- A second run finds the same eleven current rows and inserts nothing.
-- A conflicting coverage row raises an exception and the transaction rolls back.

begin;

create temporary table fictional_patient_identity (
  patient_code text primary key,
  display_name text not null,
  program text not null,
  constraint fictional_patient_identity_code check (patient_code ~ '^SM-[0-9]+$'),
  constraint fictional_patient_identity_name check (length(btrim(display_name)) > 0),
  constraint fictional_patient_identity_program check (length(btrim(program)) > 0)
) on commit drop;

insert into fictional_patient_identity (patient_code, display_name, program)
values
  ('SM-1001', 'Fictional Avery Quinn', 'Psychiatry'),
  ('SM-1002', 'Fictional Blake Nguyen', 'Psychiatry'),
  ('SM-1003', 'Fictional Casey Okonkwo', 'TMS'),
  ('SM-1004', 'Fictional Drew Patel', 'TMS'),
  ('SM-1005', 'Fictional Ellis Moreau', 'IOP'),
  ('SM-1006', 'Fictional Finley Cho', 'IOP'),
  ('SM-1007', 'Fictional Gray Ibarra', 'PHP'),
  ('SM-1008', 'Fictional Harper Singh', 'PHP'),
  ('SM-1009', 'Fictional Indigo Bergstrom', 'SUD'),
  ('SM-1010', 'Fictional Jules Okada', 'SUD');

create temporary table fictional_coverage_seed (
  patient_code text not null,
  coverage_rank smallint not null,
  payer_name text not null,
  member_id text not null,
  plan_type text,
  eligibility_status public.eligibility_status not null,
  effective_on date not null,
  termination_on date,
  primary key (patient_code, coverage_rank),
  unique (member_id),
  constraint fictional_coverage_seed_code check (patient_code ~ '^SM-[0-9]+$'),
  constraint fictional_coverage_seed_rank check (coverage_rank in (1, 2)),
  constraint fictional_coverage_seed_payer check (length(btrim(payer_name)) > 0),
  constraint fictional_coverage_seed_member check (member_id ~ '^FICTIONAL-SM[0-9]+-R[12]$'),
  constraint fictional_coverage_seed_dates check (
    termination_on is null or termination_on >= effective_on
  )
) on commit drop;

insert into fictional_coverage_seed (
  patient_code,
  coverage_rank,
  payer_name,
  member_id,
  plan_type,
  eligibility_status,
  effective_on,
  termination_on
)
values
  ('SM-1001', 1, 'Fictional Northwind Mutual', 'FICTIONAL-SM1001-R1', 'Fictional Open PPO', 'active', '2026-01-01', null),
  ('SM-1002', 1, 'Fictional Cedar Cooperative', 'FICTIONAL-SM1002-R1', 'Fictional Standard HMO', 'inactive', '2025-01-01', '2025-12-31'),
  ('SM-1003', 1, 'Fictional Lumen Assurance', 'FICTIONAL-SM1003-R1', 'Fictional Review PPO', 'pending', '2026-03-01', null),
  ('SM-1004', 1, 'Fictional Harbor Aid Society', 'FICTIONAL-SM1004-R1', null, 'unable_to_verify', '2026-02-01', null),
  ('SM-1005', 1, 'Fictional Northwind Mutual', 'FICTIONAL-SM1005-R1', 'Fictional Open PPO', 'active', '2026-01-01', null),
  ('SM-1005', 2, 'Fictional Birch Benefit Fund', 'FICTIONAL-SM1005-R2', 'Fictional Secondary PPO', 'active', '2026-01-01', '2026-12-31'),
  ('SM-1006', 1, 'Fictional Quartz Care Alliance', 'FICTIONAL-SM1006-R1', null, 'active', '2026-04-01', '2026-10-31'),
  ('SM-1007', 1, 'Fictional Pine Street Indemnity', 'FICTIONAL-SM1007-R1', 'Fictional Indemnity', 'inactive', '2024-06-01', null),
  ('SM-1008', 1, 'Fictional Lumen Assurance', 'FICTIONAL-SM1008-R1', 'Fictional Review PPO', 'pending', '2026-05-01', null),
  ('SM-1008', 2, 'Fictional Harbor Aid Society', 'FICTIONAL-SM1008-R2', null, 'unable_to_verify', '2026-05-01', null),
  ('SM-1009', 1, 'Fictional Redwood Test Plan', 'FICTIONAL-SM1009-R1', 'Fictional EPO', 'active', '2026-01-15', '2027-01-14');

create temporary table fictional_patient_snapshot (
  patient_code text primary key,
  display_name text not null,
  program text not null,
  updated_at timestamptz not null
) on commit drop;

create temporary table fictional_coverage_guard (
  check_name text primary key,
  observed integer not null
) on commit drop;

do $seed$
declare
  v_org uuid;
  v_org_count integer;
  v_missing text;
  v_conflict text;
  v_changed text;
  v_patient_count integer;
  v_patient_count_after integer;
  v_counter integer;
  v_counter_after integer;
  v_other_org_coverages integer;
  v_other_org_coverages_after integer;
  v_other_patient_coverages integer;
  v_other_patient_coverages_after integer;
  v_coverage_count integer;
  v_primary integer;
  v_secondary integer;
  v_active integer;
  v_inactive integer;
  v_pending integer;
  v_unable integer;
  v_missing_plan integer;
  v_terminations integer;
  v_uncovered integer;
begin
  select
    count(*),
    count(*) filter (where coverage_rank = 1),
    count(*) filter (where coverage_rank = 2),
    count(*) filter (where eligibility_status = 'active'),
    count(*) filter (where eligibility_status = 'inactive'),
    count(*) filter (where eligibility_status = 'pending'),
    count(*) filter (where eligibility_status = 'unable_to_verify'),
    count(*) filter (where plan_type is null),
    count(*) filter (where termination_on is not null)
  into
    v_coverage_count,
    v_primary,
    v_secondary,
    v_active,
    v_inactive,
    v_pending,
    v_unable,
    v_missing_plan,
    v_terminations
  from fictional_coverage_seed;

  if v_coverage_count <> 11
     or v_primary <> 9
     or v_secondary <> 2
     or v_active <> 5
     or v_inactive <> 2
     or v_pending <> 2
     or v_unable <> 2
     or v_missing_plan <> 3
     or v_terminations <> 4
     or exists (
       select 1
       from fictional_coverage_seed seed
       where not exists (
         select 1
         from fictional_patient_identity identity
         where identity.patient_code = seed.patient_code
       )
     )
     or exists (
       select 1
       from fictional_coverage_seed seed
       where seed.patient_code = 'SM-1010'
     )
     or (select count(*) from fictional_patient_identity) <> 10 then
    raise exception 'fictional coverage plan does not match the approved SM-1001 through SM-1010 mapping';
  end if;

  select count(*)
  into v_org_count
  from public.organizations
  where display_name = 'ShiftMesh Auth Demo';

  if v_org_count <> 1 then
    raise exception
      'expected exactly one organization with display_name ShiftMesh Auth Demo, found %',
      v_org_count;
  end if;

  select id
  into v_org
  from public.organizations
  where display_name = 'ShiftMesh Auth Demo'
  for update;

  select string_agg(identity.patient_code, ', ' order by identity.patient_code)
  into v_missing
  from fictional_patient_identity identity
  where not exists (
    select 1
    from public.patients patient
    where patient.organization_id = v_org
      and patient.patient_code = identity.patient_code
      and patient.display_name = identity.display_name
      and patient.program = identity.program
  );

  if v_missing is not null then
    raise exception
      'expected fictional patients were missing or had a different identity, so no coverage was inserted: %',
      v_missing;
  end if;

  perform patient.patient_code
  from public.patients patient
  join fictional_patient_identity identity
    on identity.patient_code = patient.patient_code
   and identity.display_name = patient.display_name
   and identity.program = patient.program
  where patient.organization_id = v_org
  order by patient.patient_code
  for update of patient;

  insert into fictional_patient_snapshot (patient_code, display_name, program, updated_at)
  select patient.patient_code, patient.display_name, patient.program, patient.updated_at
  from public.patients patient
  join fictional_patient_identity identity
    on identity.patient_code = patient.patient_code
   and identity.display_name = patient.display_name
   and identity.program = patient.program
  where patient.organization_id = v_org;

  select count(*)
  into v_patient_count
  from public.patients
  where organization_id = v_org;

  select counter.next_value
  into v_counter
  from public.organization_counters counter
  where counter.organization_id = v_org
    and counter.series = 'patient';

  if v_counter is null then
    raise exception 'patient code counter is missing for ShiftMesh Auth Demo';
  end if;

  select count(*)
  into v_other_org_coverages
  from public.insurance_coverages coverage
  where coverage.organization_id <> v_org;

  select count(*)
  into v_other_patient_coverages
  from public.insurance_coverages coverage
  join public.patients patient
    on patient.id = coverage.patient_id
   and patient.organization_id = coverage.organization_id
  where coverage.organization_id = v_org
    and not exists (
      select 1
      from fictional_patient_identity identity
      where identity.patient_code = patient.patient_code
    );

  perform coverage.id
  from public.insurance_coverages coverage
  join public.patients patient
    on patient.id = coverage.patient_id
   and patient.organization_id = coverage.organization_id
  join fictional_patient_identity identity
    on identity.patient_code = patient.patient_code
  where coverage.organization_id = v_org
  order by patient.patient_code, coverage.coverage_rank, coverage.id
  for update of coverage;

  select string_agg(
    patient.patient_code || ' rank ' || coverage.coverage_rank::text,
    ', ' order by patient.patient_code, coverage.coverage_rank
  )
  into v_conflict
  from public.insurance_coverages coverage
  join public.patients patient
    on patient.id = coverage.patient_id
   and patient.organization_id = coverage.organization_id
  join fictional_patient_identity identity
    on identity.patient_code = patient.patient_code
  where coverage.organization_id = v_org
    and not exists (
      select 1
      from fictional_coverage_seed seed
      where seed.patient_code = patient.patient_code
        and seed.coverage_rank = coverage.coverage_rank
        and coverage.payer_name = seed.payer_name
        and coverage.member_id = seed.member_id
        and coverage.group_number is null
        and coverage.plan_type is not distinct from seed.plan_type
        and coverage.subscriber_relationship is null
        and coverage.eligibility_status = seed.eligibility_status
        and coverage.effective_on = seed.effective_on
        and coverage.termination_on is not distinct from seed.termination_on
        and coverage.superseded_at is null
        and coverage.superseded_by_coverage_id is null
    );

  if v_conflict is not null then
    raise exception
      'existing coverage conflicts with the fictional seed, so nothing was inserted: %',
      v_conflict;
  end if;

  insert into public.insurance_coverages (
    organization_id,
    patient_id,
    payer_name,
    member_id,
    group_number,
    plan_type,
    subscriber_relationship,
    coverage_rank,
    eligibility_status,
    effective_on,
    termination_on
  )
  select
    v_org,
    patient.id,
    seed.payer_name,
    seed.member_id,
    null,
    seed.plan_type,
    null,
    seed.coverage_rank,
    seed.eligibility_status,
    seed.effective_on,
    seed.termination_on
  from fictional_coverage_seed seed
  join fictional_patient_identity identity
    on identity.patient_code = seed.patient_code
  join public.patients patient
    on patient.organization_id = v_org
   and patient.patient_code = identity.patient_code
   and patient.display_name = identity.display_name
   and patient.program = identity.program
  where not exists (
    select 1
    from public.insurance_coverages coverage
    where coverage.organization_id = v_org
      and coverage.patient_id = patient.id
      and coverage.coverage_rank = seed.coverage_rank
      and coverage.superseded_at is null
  );

  select string_agg(
    patient.patient_code || ' rank ' || coverage.coverage_rank::text,
    ', ' order by patient.patient_code, coverage.coverage_rank
  )
  into v_conflict
  from public.insurance_coverages coverage
  join public.patients patient
    on patient.id = coverage.patient_id
   and patient.organization_id = coverage.organization_id
  join fictional_patient_identity identity
    on identity.patient_code = patient.patient_code
  where coverage.organization_id = v_org
    and not exists (
      select 1
      from fictional_coverage_seed seed
      where seed.patient_code = patient.patient_code
        and seed.coverage_rank = coverage.coverage_rank
        and coverage.payer_name = seed.payer_name
        and coverage.member_id = seed.member_id
        and coverage.group_number is null
        and coverage.plan_type is not distinct from seed.plan_type
        and coverage.subscriber_relationship is null
        and coverage.eligibility_status = seed.eligibility_status
        and coverage.effective_on = seed.effective_on
        and coverage.termination_on is not distinct from seed.termination_on
        and coverage.superseded_at is null
        and coverage.superseded_by_coverage_id is null
    );

  if v_conflict is not null then
    raise exception
      'coverage rows for the fictional patients do not match the planned seed: %',
      v_conflict;
  end if;

  select
    count(*),
    count(*) filter (where coverage.coverage_rank = 1),
    count(*) filter (where coverage.coverage_rank = 2),
    count(*) filter (where coverage.eligibility_status = 'active'),
    count(*) filter (where coverage.eligibility_status = 'inactive'),
    count(*) filter (where coverage.eligibility_status = 'pending'),
    count(*) filter (where coverage.eligibility_status = 'unable_to_verify'),
    count(*) filter (where coverage.plan_type is null),
    count(*) filter (where coverage.termination_on is not null)
  into
    v_coverage_count,
    v_primary,
    v_secondary,
    v_active,
    v_inactive,
    v_pending,
    v_unable,
    v_missing_plan,
    v_terminations
  from public.insurance_coverages coverage
  join public.patients patient
    on patient.id = coverage.patient_id
   and patient.organization_id = coverage.organization_id
  join fictional_patient_identity identity
    on identity.patient_code = patient.patient_code
  where coverage.organization_id = v_org;

  select count(*)
  into v_uncovered
  from public.insurance_coverages coverage
  join public.patients patient
    on patient.id = coverage.patient_id
   and patient.organization_id = coverage.organization_id
  where coverage.organization_id = v_org
    and patient.patient_code = 'SM-1010';

  if v_coverage_count <> 11
     or v_primary <> 9
     or v_secondary <> 2
     or v_active <> 5
     or v_inactive <> 2
     or v_pending <> 2
     or v_unable <> 2
     or v_missing_plan <> 3
     or v_terminations <> 4
     or v_uncovered <> 0 then
    raise exception
      'fictional coverage verification failed: rows %, primary %, secondary %, active %, inactive %, pending %, unable %, missing plan %, terminations %, SM-1010 %',
      v_coverage_count,
      v_primary,
      v_secondary,
      v_active,
      v_inactive,
      v_pending,
      v_unable,
      v_missing_plan,
      v_terminations,
      v_uncovered;
  end if;

  select string_agg(snapshot.patient_code, ', ' order by snapshot.patient_code)
  into v_changed
  from fictional_patient_snapshot snapshot
  join public.patients patient
    on patient.organization_id = v_org
   and patient.patient_code = snapshot.patient_code
  where patient.display_name is distinct from snapshot.display_name
     or patient.program is distinct from snapshot.program
     or patient.updated_at is distinct from snapshot.updated_at;

  if v_changed is not null then
    raise exception 'fictional patient rows changed during the coverage seed: %', v_changed;
  end if;

  select count(*)
  into v_patient_count_after
  from public.patients
  where organization_id = v_org;

  select counter.next_value
  into v_counter_after
  from public.organization_counters counter
  where counter.organization_id = v_org
    and counter.series = 'patient';

  select count(*)
  into v_other_org_coverages_after
  from public.insurance_coverages coverage
  where coverage.organization_id <> v_org;

  select count(*)
  into v_other_patient_coverages_after
  from public.insurance_coverages coverage
  join public.patients patient
    on patient.id = coverage.patient_id
   and patient.organization_id = coverage.organization_id
  where coverage.organization_id = v_org
    and not exists (
      select 1
      from fictional_patient_identity identity
      where identity.patient_code = patient.patient_code
    );

  if v_patient_count_after is distinct from v_patient_count
     or v_counter_after is distinct from v_counter
     or v_other_org_coverages_after is distinct from v_other_org_coverages
     or v_other_patient_coverages_after is distinct from v_other_patient_coverages then
    raise exception 'the coverage seed changed patients, the patient counter, or coverage outside the ten fictional patients';
  end if;

  insert into fictional_coverage_guard (check_name, observed)
  values
    ('coverage_rows', v_coverage_count),
    ('primary_rows', v_primary),
    ('secondary_rows', v_secondary),
    ('active_rows', v_active),
    ('inactive_rows', v_inactive),
    ('pending_rows', v_pending),
    ('unable_to_verify_rows', v_unable),
    ('missing_plan_types', v_missing_plan),
    ('termination_dates', v_terminations),
    ('sm_1010_coverage_rows', v_uncovered);
end;
$seed$;

select check_name, observed
from fictional_coverage_guard
order by check_name;

select
  patient.patient_code,
  patient.display_name,
  coverage.coverage_rank,
  coverage.payer_name,
  coverage.plan_type,
  coverage.eligibility_status,
  coverage.effective_on,
  coverage.termination_on,
  coverage.member_id
from fictional_coverage_seed seed
join public.organizations organization
  on organization.display_name = 'ShiftMesh Auth Demo'
join public.patients patient
  on patient.organization_id = organization.id
 and patient.patient_code = seed.patient_code
join public.insurance_coverages coverage
  on coverage.organization_id = patient.organization_id
 and coverage.patient_id = patient.id
 and coverage.coverage_rank = seed.coverage_rank
 and coverage.superseded_at is null
order by patient.patient_code, coverage.coverage_rank;

select
  identity.patient_code,
  identity.display_name,
  count(coverage.id) as coverage_count
from fictional_patient_identity identity
join public.organizations organization
  on organization.display_name = 'ShiftMesh Auth Demo'
join public.patients patient
  on patient.organization_id = organization.id
 and patient.patient_code = identity.patient_code
 and patient.display_name = identity.display_name
 and patient.program = identity.program
left join public.insurance_coverages coverage
  on coverage.organization_id = patient.organization_id
 and coverage.patient_id = patient.id
group by identity.patient_code, identity.display_name
order by identity.patient_code;

commit;
