-- Route driver account linkage through verified active memberships.
begin;

revoke insert, update, delete on public.courier_drivers from authenticated;
grant update (full_name, phone, vehicle_type, plate, status) on public.courier_drivers to authenticated;

drop policy courier_drivers_manage_admin on public.courier_drivers;
alter policy courier_drivers_select_courier on public.courier_drivers using (
  public.dentaya_has_workspace_access(organization_id, 'courier', array['owner', 'admin'])
  or (user_id = (select auth.uid()) and public.dentaya_has_workspace_access(organization_id, 'courier', array['courier']))
);
create policy courier_drivers_update_own_network on public.courier_drivers
for update to authenticated
using (public.dentaya_has_workspace_access(organization_id, 'courier', array['owner', 'admin']))
with check (public.dentaya_has_workspace_access(organization_id, 'courier', array['owner', 'admin']));

create function public.dentaya_list_courier_driver_candidates(p_organization_id uuid)
returns table(membership_id uuid, full_name text, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.dentaya_has_workspace_access(p_organization_id, 'courier', array['owner', 'admin']) then
    raise exception 'COURIER_PROFILE_MANAGER_REQUIRED' using errcode = '42501';
  end if;
  return query
    select m.id, p.full_name, u.email
    from public.memberships m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = m.user_id
    where m.organization_id = p_organization_id and m.role = 'courier' and m.status = 'active'
      and not exists (
        select 1 from public.courier_drivers d
        where d.organization_id = p_organization_id and d.user_id = m.user_id
      )
    order by p.full_name nulls last, u.email nulls last, m.id;
end;
$$;

create function public.dentaya_link_courier_driver_profile(
  p_organization_id uuid,
  p_membership_id uuid,
  p_full_name text,
  p_vehicle_type text,
  p_plate text default null,
  p_driver_profile_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_linked_id uuid;
  v_full_name text := btrim(coalesce(p_full_name, ''));
  v_plate text := nullif(btrim(p_plate), '');
begin
  perform 1 from public.memberships m
  join public.organizations o on o.id = m.organization_id
  where m.organization_id = p_organization_id and o.org_type = 'courier'
    and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin')
  for share of m;
  if not found then
    raise exception 'COURIER_PROFILE_MANAGER_REQUIRED' using errcode = '42501';
  end if;

  if char_length(v_full_name) not between 2 and 120
    or p_vehicle_type is null or p_vehicle_type not in ('motorcycle', 'car', 'van', 'bicycle', 'walking', 'truck')
    or char_length(v_plate) > 20 then
    raise exception 'COURIER_PROFILE_INVALID_DETAILS' using errcode = '22023';
  end if;

  -- The membership lock serializes retries and blocks concurrent role changes.
  select m.user_id into v_user_id from public.memberships m
  where m.id = p_membership_id and m.organization_id = p_organization_id
    and m.role = 'courier' and m.status = 'active'
  for update;
  if not found then
    raise exception 'COURIER_PROFILE_ACTIVE_MEMBER_REQUIRED' using errcode = '42501';
  end if;

  select id into v_linked_id from public.courier_drivers
  where organization_id = p_organization_id and user_id = v_user_id
  order by created_at, id limit 1;
  if found then
    if p_driver_profile_id is not null and p_driver_profile_id <> v_linked_id then
      raise exception 'COURIER_PROFILE_ALREADY_LINKED' using errcode = '23505';
    end if;
    return v_linked_id;
  end if;

  if p_driver_profile_id is not null then
    update public.courier_drivers
    set user_id = v_user_id, full_name = v_full_name, vehicle_type = p_vehicle_type, plate = v_plate
    where id = p_driver_profile_id and organization_id = p_organization_id
      and user_id is null and status <> 'suspended'
    returning id into v_linked_id;
    if not found then
      raise exception 'COURIER_PROFILE_UNAVAILABLE' using errcode = '22023';
    end if;
  else
    insert into public.courier_drivers(organization_id, user_id, full_name, vehicle_type, plate)
    values (p_organization_id, v_user_id, v_full_name, p_vehicle_type, v_plate)
    returning id into v_linked_id;
  end if;
  return v_linked_id;
end;
$$;

revoke all on function public.dentaya_list_courier_driver_candidates(uuid) from public, anon;
revoke all on function public.dentaya_link_courier_driver_profile(uuid, uuid, text, text, text, uuid) from public, anon;
grant execute on function public.dentaya_list_courier_driver_candidates(uuid) to authenticated;
grant execute on function public.dentaya_link_courier_driver_profile(uuid, uuid, text, text, text, uuid) to authenticated;

commit;
