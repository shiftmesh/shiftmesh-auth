-- Fictional patients for the existing ShiftMesh Auth Demo organization.
-- Development data only. No dates of birth, insurance, clinical notes, or documents.
--
-- This is a manual script. It is not a migration and it is not wired to `supabase start`.
-- Run it once in the Supabase SQL editor as the table owner after review.
-- Do not run it from the Next.js app, and do not use a service-role key.
--
-- The script inserts only. It does not update or delete patient rows.
-- A second run finds the same ten rows and inserts nothing.
-- The patient code counter is raised only when that is required to stay ahead of
-- the highest SM- suffix already stored. It is never lowered.

begin;

create temporary table fictional_patient_seed (
  patient_code text primary key,
  display_name text not null,
  program text not null,
  constraint fictional_patient_seed_code check (patient_code ~ '^SM-[0-9]+$'),
  constraint fictional_patient_seed_name check (length(btrim(display_name)) > 0),
  constraint fictional_patient_seed_program check (length(btrim(program)) > 0)
) on commit drop;

insert into fictional_patient_seed (patient_code, display_name, program)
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

do $seed$
declare
  v_org uuid;
  v_org_count integer;
  v_blocked text;
  v_missing text;
begin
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

  select string_agg(s.patient_code, ', ' order by s.patient_code)
  into v_blocked
  from fictional_patient_seed s
  where exists (
    select 1
    from public.patients existing
    where existing.organization_id = v_org
      and existing.patient_code = s.patient_code
      and (
        existing.display_name is distinct from s.display_name
        or existing.program is distinct from s.program
      )
  );

  if v_blocked is not null then
    raise exception
      'patient codes already belong to different rows, so the fictional seed was not inserted: %',
      v_blocked;
  end if;

  select string_agg(s.patient_code, ', ' order by s.patient_code)
  into v_blocked
  from fictional_patient_seed s
  where exists (
    select 1
    from public.patients existing
    where existing.organization_id = v_org
      and existing.display_name = s.display_name
      and (
        existing.patient_code is distinct from s.patient_code
        or existing.program is distinct from s.program
      )
  );

  if v_blocked is not null then
    raise exception
      'fictional names already belong to different rows, so the seed was not inserted: %',
      v_blocked;
  end if;

  insert into public.patients (organization_id, patient_code, display_name, program)
  select v_org, s.patient_code, s.display_name, s.program
  from fictional_patient_seed s
  where not exists (
    select 1
    from public.patients existing
    where existing.organization_id = v_org
      and existing.patient_code = s.patient_code
      and existing.display_name = s.display_name
      and existing.program = s.program
  )
  on conflict on constraint patients_code_unique do nothing;

  select string_agg(s.patient_code, ', ' order by s.patient_code)
  into v_missing
  from fictional_patient_seed s
  where not exists (
    select 1
    from public.patients existing
    where existing.organization_id = v_org
      and existing.patient_code = s.patient_code
      and existing.display_name = s.display_name
      and existing.program = s.program
  );

  if v_missing is not null then
    raise exception
      'fictional patient seed did not store the planned rows: %',
      v_missing;
  end if;

  update public.organization_counters counter
  set next_value = greatest(
    counter.next_value,
    (
      select coalesce(
        max((substring(existing.patient_code from '^SM-([0-9]+)$'))::integer),
        0
      ) + 1
      from public.patients existing
      where existing.organization_id = v_org
        and existing.patient_code ~ '^SM-[0-9]+$'
    )
  )
  where counter.organization_id = v_org
    and counter.series = 'patient';

  if not found then
    raise exception 'patient code counter is missing for ShiftMesh Auth Demo';
  end if;
end;
$seed$;

select count(*) as organization_patient_count
from public.patients patient
join public.organizations organization
  on organization.id = patient.organization_id
where organization.display_name = 'ShiftMesh Auth Demo';

select patient.program, count(*) as patient_count
from public.patients patient
join public.organizations organization
  on organization.id = patient.organization_id
where organization.display_name = 'ShiftMesh Auth Demo'
group by patient.program
order by patient.program;

select seed.patient_code, seed.display_name, seed.program
from fictional_patient_seed seed
join public.organizations organization
  on organization.display_name = 'ShiftMesh Auth Demo'
join public.patients patient
  on patient.organization_id = organization.id
 and patient.patient_code = seed.patient_code
 and patient.display_name = seed.display_name
 and patient.program = seed.program
order by seed.patient_code;

commit;
