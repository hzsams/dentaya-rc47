-- Keep the existing patient-calendar model and enforce its one-active-slot rule
-- on writes. Legacy appointments are left in place.
create schema if not exists dentaya_appointments_private;
revoke all on schema dentaya_appointments_private from public, anon, authenticated;

create table dentaya_appointments_private.patient_schedule_locks (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  primary key (organization_id, patient_id)
);

create policy appointments_require_clinic on public.appointments
as restrictive for all
using (exists (
  select 1 from public.organizations o
  join public.patients p on p.owning_org_id = o.id and p.demo_mode = o.demo_mode
  where o.id = appointments.organization_id and o.org_type = 'clinic'
    and p.id = appointments.patient_id
))
with check (exists (
  select 1 from public.organizations o
  join public.patients p on p.owning_org_id = o.id and p.demo_mode = o.demo_mode
  where o.id = appointments.organization_id and o.org_type = 'clinic'
    and p.id = appointments.patient_id
));

create function dentaya_appointments_private.check_active_slot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status not in ('scheduled', 'confirmed') then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status in ('scheduled', 'confirmed')
    and new.organization_id = old.organization_id and new.patient_id = old.patient_id
    and new.scheduled_at = old.scheduled_at and new.duration_minutes = old.duration_minutes then
    return new;
  end if;

  -- The table's RLS still controls the write. Check scope before reading the
  -- existing schedule so a rejected insert cannot reveal another patient's slot.
  if (select auth.uid()) is null and current_setting('role', true) in ('anon', 'authenticated') then
    return new;
  end if;
  if (select auth.uid()) is not null and (
    not public.is_org_role(new.organization_id, array['owner', 'admin', 'dentist', 'assistant'])
    or not exists (
      select 1 from public.patients p
      join public.organizations o on o.id = p.owning_org_id
      where p.id = new.patient_id and o.id = new.organization_id and o.org_type = 'clinic'
        and p.demo_mode = o.demo_mode
    )
  ) then
    return new;
  end if;

  -- Updating the guard row serializes writers for this org and patient. Under
  -- stronger transaction isolation an incompatible snapshot fails to serialize.
  insert into dentaya_appointments_private.patient_schedule_locks as locks (organization_id, patient_id)
  values (new.organization_id, new.patient_id)
  on conflict (organization_id, patient_id) do update
    set patient_id = locks.patient_id;

  if exists (
    select 1 from public.appointments a
    where a.organization_id = new.organization_id and a.patient_id = new.patient_id
      and a.id <> new.id
      and a.status in ('scheduled', 'confirmed')
      and (tg_op <> 'INSERT' or new.client_request_id is null
        or a.client_request_id is distinct from new.client_request_id)
      and a.scheduled_at >= new.scheduled_at - interval '480 minutes'
      and a.scheduled_at < new.scheduled_at + new.duration_minutes * interval '1 minute'
      and a.scheduled_at + a.duration_minutes * interval '1 minute' > new.scheduled_at
  ) then
    raise exception 'Active appointment overlaps the requested patient slot.'
      using errcode = '23P01';
  end if;
  return new;
end;
$$;

revoke all on function dentaya_appointments_private.check_active_slot() from public, anon, authenticated;
create trigger appointments_check_active_slot
before insert or update of scheduled_at, duration_minutes, status on public.appointments
for each row execute function dentaya_appointments_private.check_active_slot();
