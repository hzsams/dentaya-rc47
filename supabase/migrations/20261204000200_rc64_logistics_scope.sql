-- RC64 scope: a courier network's administrators dispatch; an individual courier works only on their own assignments.
create or replace function public.can_operate_courier_assignment(p_organization_id uuid, p_driver_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.is_org_role(p_organization_id, array['owner', 'admin'])
    or (
      public.is_org_role(p_organization_id, array['courier'])
      and exists (
        select 1 from public.courier_drivers d
        where d.id = p_driver_id and d.organization_id = p_organization_id
          and d.user_id = (select auth.uid())
      )
    ), false
  )
$$;

revoke all on function public.can_operate_courier_assignment(uuid, uuid) from public, anon;
grant execute on function public.can_operate_courier_assignment(uuid, uuid) to authenticated;

create index if not exists shipments_courier_driver_updated_idx
  on public.shipments(courier_org_id, courier_driver_id, updated_at desc);

drop policy if exists shipments_select_participants on public.shipments;
create policy shipments_select_participants on public.shipments for select
using (
  public.is_org_member(from_org_id) or public.is_org_member(to_org_id)
  or public.can_operate_courier_assignment(courier_org_id, courier_driver_id)
);

drop policy if exists shipments_update_courier on public.shipments;
create policy shipments_update_courier on public.shipments for update
using (public.can_operate_courier_assignment(courier_org_id, courier_driver_id))
with check (public.can_operate_courier_assignment(courier_org_id, courier_driver_id));

create table public.shipment_events (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  event_type text not null check (event_type in ('created', 'status_changed', 'network_changed', 'driver_changed')),
  from_status text,
  to_status text not null,
  actor_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default clock_timestamp()
);

alter table public.shipment_events enable row level security;
revoke all on public.shipment_events from public, anon, authenticated;
grant select on public.shipment_events to authenticated;
create index shipment_events_shipment_time_idx on public.shipment_events(shipment_id, occurred_at desc);
create policy shipment_events_select_participants on public.shipment_events for select to authenticated
using (exists (select 1 from public.shipments s where s.id = shipment_id));

create or replace function public.record_shipment_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text;
  v_from text;
begin
  if tg_op = 'INSERT' then
    v_event := 'created';
  else
    v_from := old.status;
    v_event := case
      when new.courier_org_id is distinct from old.courier_org_id then 'network_changed'
      when new.courier_driver_id is distinct from old.courier_driver_id then 'driver_changed'
      when new.status is distinct from old.status then 'status_changed'
    end;
  end if;
  if v_event is not null then
    insert into public.shipment_events(shipment_id, event_type, from_status, to_status, actor_id)
    values (new.id, v_event, v_from, new.status, auth.uid());
  end if;
  return new;
end;
$$;

revoke all on function public.record_shipment_event() from public, anon, authenticated;
create trigger shipments_record_event after insert or update on public.shipments
for each row execute function public.record_shipment_event();

-- All shipment creation goes through the existing case-scoped RPC, which validates
-- the participant roles, workflow phase and the single-active-shipment invariant.
revoke insert, update, delete on public.shipments from authenticated;
grant update (status, courier_driver_id, courier_name) on public.shipments to authenticated;

-- Legacy free-text notes may contain material entered by a clinical participant.
-- The courier row projection carries operational fields without exposing those notes.
revoke select on public.shipments from authenticated;
grant select (id, case_id, from_org_id, to_org_id, courier_org_id, courier_driver_id,
  courier_name, tracking_code, status, pickup_at, delivered_at, pickup_label, dropoff_label,
  pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, created_by, client_request_id, created_at,
  updated_at, pickup_address_text, dropoff_address_text, planned_distance_meters,
  planned_duration_seconds, remaining_distance_meters, remaining_duration_seconds,
  route_polyline, route_calculated_at, eta_at, actual_distance_meters, actual_duration_seconds)
on public.shipments to authenticated;

create or replace function public.dentaya_shipment_participant_note(p_shipment_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.notes from public.shipments s where s.id = p_shipment_id
    and (public.is_org_member(s.from_org_id) or public.is_org_member(s.to_org_id))
$$;

revoke all on function public.dentaya_shipment_participant_note(uuid) from public, anon;
grant execute on function public.dentaya_shipment_participant_note(uuid) to authenticated;

create or replace function public.guard_direct_shipment_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then return new; end if;

  if new.courier_driver_id is distinct from old.courier_driver_id or new.courier_name is distinct from old.courier_name then
    if not public.is_org_role(old.courier_org_id, array['owner', 'admin']) then
      raise exception 'Only courier management can assign a driver.' using errcode = '42501';
    end if;
    if old.status not in ('created', 'pickup_requested') or new.status <> old.status then
      raise exception 'Driver assignment is only allowed before pickup.' using errcode = '23514';
    end if;
    new.courier_name := (select d.full_name from public.courier_drivers d where d.id = new.courier_driver_id);
  end if;

  if new.status is distinct from old.status and new.status = 'cancelled'
    and not public.is_org_role(old.courier_org_id, array['owner', 'admin']) then
    raise exception 'Only courier management can cancel a shipment.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_direct_shipment_update() from public, anon, authenticated;
create trigger shipments_guard_direct_update before update on public.shipments
for each row execute function public.guard_direct_shipment_update();

drop policy if exists courier_drivers_select_courier on public.courier_drivers;
create policy courier_drivers_select_courier on public.courier_drivers for select
using (public.can_operate_courier_assignment(organization_id, id));

drop policy if exists courier_locations_insert_courier on public.courier_locations;
create policy courier_locations_insert_courier on public.courier_locations for insert
with check (
  created_by = (select auth.uid()) and courier_driver_id is not null
  and exists (
    select 1 from public.shipments s
    join public.courier_drivers d on d.id = s.courier_driver_id
    where s.id = courier_locations.shipment_id
      and s.courier_org_id = courier_locations.courier_org_id
      and s.courier_driver_id = courier_locations.courier_driver_id
      and s.status in ('pickup_requested', 'picked_up', 'in_transit')
      and d.user_id = (select auth.uid())
      and public.can_operate_courier_assignment(s.courier_org_id, s.courier_driver_id)
  )
);

revoke select, insert, update, delete on public.shipment_delivery_proofs from authenticated;
grant select (id, shipment_id, recipient_name, confirmation_code_last4, delivery_note, photo_path,
  created_by, created_at) on public.shipment_delivery_proofs to authenticated;
revoke update, delete on public.courier_locations from authenticated;

-- The existing completion RPC is SECURITY DEFINER, so RLS alone cannot protect it.
create or replace function public.guard_assigned_delivery_proof()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is distinct from (select auth.uid()) or not exists (
    select 1 from public.shipments s
    where s.id = new.shipment_id
      and public.can_operate_courier_assignment(s.courier_org_id, s.courier_driver_id)
  ) then
    raise exception 'Only courier management or the assigned driver can record delivery proof.' using errcode = '42501';
  end if;

  if new.photo_path is not null and not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'dentaya-files' and o.name = new.photo_path
      and o.owner_id::text = new.created_by::text
  ) then
    raise exception 'Delivery proof photo needs an uploaded file owned by the recording user.' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_assigned_delivery_proof() from public, anon, authenticated;
drop trigger if exists shipment_delivery_proofs_guard_assignment on public.shipment_delivery_proofs;
create trigger shipment_delivery_proofs_guard_assignment before insert on public.shipment_delivery_proofs
for each row execute function public.guard_assigned_delivery_proof();

create or replace function public.can_access_dentaya_object(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id_text text := split_part(object_name, '/', 2);
begin
  if object_name ~ '^cases/[0-9a-fA-F-]{36}/' then
    return public.can_access_case(v_id_text::uuid);
  end if;
  if object_name ~ '^patients/[0-9a-fA-F-]{36}/' then
    return public.can_access_patient(v_id_text::uuid);
  end if;
  if object_name ~ '^shipments/[0-9a-fA-F-]{36}/' then
    return exists (
      select 1 from public.shipments s
      where s.id = v_id_text::uuid
        and (
          public.is_org_member(s.from_org_id)
          or public.is_org_member(s.to_org_id)
          or public.can_operate_courier_assignment(s.courier_org_id, s.courier_driver_id)
        )
    );
  end if;
  return false;
exception when invalid_text_representation then
  return false;
end;
$$;

revoke all on function public.can_access_dentaya_object(text) from public, anon;
grant execute on function public.can_access_dentaya_object(text) to authenticated;

create or replace function public.can_write_dentaya_object(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if object_name not like 'shipments/%' then return public.can_access_dentaya_object(object_name); end if;
  if object_name !~ '^shipments/[0-9a-fA-F-]{36}/proof/[A-Za-z0-9._-]+$' then return false; end if;
  return exists (
    select 1 from public.shipments s
    where s.id = split_part(object_name, '/', 2)::uuid and s.status = 'in_transit'
      and public.can_operate_courier_assignment(s.courier_org_id, s.courier_driver_id)
  ) and not exists (select 1 from public.shipment_delivery_proofs p where p.photo_path = object_name);
exception when invalid_text_representation then
  return false;
end;
$$;

revoke all on function public.can_write_dentaya_object(text) from public, anon;
grant execute on function public.can_write_dentaya_object(text) to authenticated;

alter policy dentaya_files_insert_accessible on storage.objects
with check (bucket_id = 'dentaya-files' and public.can_write_dentaya_object(name));
alter policy dentaya_files_update_owner on storage.objects
using (bucket_id = 'dentaya-files' and owner_id::text = (select auth.uid())::text and public.can_write_dentaya_object(name))
with check (bucket_id = 'dentaya-files' and owner_id::text = (select auth.uid())::text and public.can_write_dentaya_object(name));
alter policy dentaya_files_delete_owner on storage.objects
using (bucket_id = 'dentaya-files' and owner_id::text = (select auth.uid())::text and public.can_write_dentaya_object(name));

create or replace function public.dentaya_record_route_snapshot(
  p_shipment_id uuid,
  p_planned_distance_meters integer,
  p_planned_duration_seconds integer,
  p_remaining_distance_meters integer,
  p_remaining_duration_seconds integer,
  p_eta_at timestamptz,
  p_polyline text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shipment public.shipments%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into v_shipment from public.shipments where id = p_shipment_id for update;
  if not found then raise exception 'Shipment not found.' using errcode = 'P0002'; end if;

  if not (
    public.is_org_member(v_shipment.from_org_id)
    or public.is_org_member(v_shipment.to_org_id)
    or public.can_operate_courier_assignment(v_shipment.courier_org_id, v_shipment.courier_driver_id)
  ) then
    raise exception 'Shipment access denied.' using errcode = '42501';
  end if;

  if coalesce(p_planned_distance_meters, 0) < 0 or coalesce(p_planned_distance_meters, 0) > 5000000
    or coalesce(p_remaining_distance_meters, 0) < 0 or coalesce(p_remaining_distance_meters, 0) > 5000000
    or coalesce(p_planned_duration_seconds, 0) < 0 or coalesce(p_planned_duration_seconds, 0) > 604800
    or coalesce(p_remaining_duration_seconds, 0) < 0 or coalesce(p_remaining_duration_seconds, 0) > 604800 then
    raise exception 'Route metrics are outside allowed bounds.' using errcode = '23514';
  end if;

  if p_polyline is not null and char_length(p_polyline) > 100000 then
    raise exception 'Route polyline is too long.' using errcode = '22001';
  end if;

  update public.shipments
  set planned_distance_meters = coalesce(p_planned_distance_meters, planned_distance_meters),
      planned_duration_seconds = coalesce(p_planned_duration_seconds, planned_duration_seconds),
      remaining_distance_meters = p_remaining_distance_meters,
      remaining_duration_seconds = p_remaining_duration_seconds,
      route_polyline = p_polyline,
      route_calculated_at = now(),
      eta_at = p_eta_at,
      updated_at = now()
  where id = p_shipment_id;

  return p_shipment_id;
end;
$$;

revoke all on function public.dentaya_record_route_snapshot(uuid, integer, integer, integer, integer, timestamptz, text) from public, anon;
grant execute on function public.dentaya_record_route_snapshot(uuid, integer, integer, integer, integer, timestamptz, text) to authenticated;

create or replace function public.dentaya_shipment_actual_distance_meters(p_shipment_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  with ordered as (
    select
      latitude,
      longitude,
      lag(latitude) over (order by recorded_at, id) as prev_latitude,
      lag(longitude) over (order by recorded_at, id) as prev_longitude
    from public.courier_locations
    where shipment_id = p_shipment_id
  ), segments as (
    select
      6371000.0 * acos(
        least(1.0, greatest(-1.0,
          sin(radians(prev_latitude)) * sin(radians(latitude))
          + cos(radians(prev_latitude)) * cos(radians(latitude))
          * cos(radians(longitude - prev_longitude))
        ))
      ) as meters
    from ordered
    where prev_latitude is not null and prev_longitude is not null
  )
  select round(sum(meters))::integer from segments
$$;

revoke all on function public.dentaya_shipment_actual_distance_meters(uuid) from public, anon, authenticated;

