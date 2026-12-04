-- Case-linked scans stay with their case. Unassigned patient scans belong to
-- the clinic that owns the patient profile until explicitly linked to a case.
create or replace function public.can_view_dentaya_scan(target_scan uuid, target_patient uuid, target_case uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.patients p
    join public.organizations o on o.id = p.owning_org_id and o.org_type = 'clinic'
    where p.id = target_patient and public.is_org_member(o.id)
  ) or (
    target_case is not null and exists (
      select 1 from public.cases c
      where c.id = target_case and c.patient_id = target_patient and public.can_access_case(c.id)
    )
  ) or (
    target_case is null and exists (
      select 1 from public.design_projects p
      join public.cases c on c.id = p.case_id
      where p.source_scan_id = target_scan
        and p.lab_org_id = c.lab_org_id
        and c.patient_id = target_patient
        and public.can_access_case(c.id)
    )
  );
$$;

create or replace function public.can_record_dentaya_scan(target_org uuid, target_patient uuid, target_case uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.organizations o
    join public.patients p on p.id = target_patient
    left join public.cases c on c.id = target_case and c.patient_id = p.id
    where o.id = target_org
      and (
        (o.org_type = 'clinic' and p.owning_org_id = o.id
          and (target_case is null or c.clinic_org_id = o.id)
          and public.is_org_role(o.id, array['owner','admin','dentist','assistant']))
        or
        (o.org_type = 'laboratory' and c.lab_org_id = o.id
          and public.is_org_role(o.id, array['owner','admin','technician']))
      )
  );
$$;

revoke all on function public.can_view_dentaya_scan(uuid, uuid, uuid) from public, anon;
revoke all on function public.can_record_dentaya_scan(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_view_dentaya_scan(uuid, uuid, uuid) to authenticated;
grant execute on function public.can_record_dentaya_scan(uuid, uuid, uuid) to authenticated;

alter policy scan_sessions_select_accessible on public.scan_sessions using (
  public.can_view_dentaya_scan(id, patient_id, case_id)
);
alter policy scan_sessions_insert_member on public.scan_sessions with check (
  created_by = (select auth.uid()) and public.can_record_dentaya_scan(captured_by_org_id, patient_id, case_id)
);
alter policy scan_sessions_update_creator on public.scan_sessions
using (created_by = (select auth.uid()) and public.can_record_dentaya_scan(captured_by_org_id, patient_id, case_id))
with check (created_by = (select auth.uid()) and public.can_record_dentaya_scan(captured_by_org_id, patient_id, case_id));
alter policy scan_sessions_delete_creator on public.scan_sessions using (
  created_by = (select auth.uid()) and public.can_record_dentaya_scan(captured_by_org_id, patient_id, case_id)
);

-- Preserve previously referenced legacy sources without allowing a new CAD
-- source assignment to expose an unassigned clinic scan.
create or replace function public.guard_dentaya_design_scan_source()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.source_scan_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.source_scan_id is not distinct from new.source_scan_id
    and old.case_id = new.case_id and old.lab_org_id = new.lab_org_id then return new; end if;
  if not exists (
    select 1
    from public.cases c
    join public.scan_sessions s on s.patient_id = c.patient_id and s.id = new.source_scan_id
    where c.id = new.case_id and c.lab_org_id = new.lab_org_id
      and (s.case_id = c.id or (s.case_id is not null and s.captured_by_org_id = c.lab_org_id))
  ) then
    raise exception 'The design source must be a case scan or a scan from the assigned laboratory.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_dentaya_design_scan_source() from public, anon, authenticated;
create trigger design_projects_guard_scan_source before insert or update of source_scan_id,case_id,lab_org_id on public.design_projects
for each row execute function public.guard_dentaya_design_scan_source();

create or replace function public.can_access_dentaya_scan_asset(asset_path text, editing boolean)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  folder text := split_part(asset_path, '/', 1);
  kind text := split_part(asset_path, '/', 3);
  resource_id uuid;
begin
  if folder = 'patients' and kind = 'scans' then
    resource_id := split_part(asset_path, '/', 2)::uuid;
    if editing then
      return exists (
        select 1 from public.patients p
        where p.id = resource_id and public.can_record_dentaya_scan(p.owning_org_id, p.id, null)
      );
    end if;
    return public.can_view_dentaya_scan(null, resource_id, null) or exists (
      select 1 from public.scan_sessions s
      join public.patients p on p.id = s.patient_id and s.captured_by_org_id = p.owning_org_id
      where s.patient_id = resource_id and s.case_id is null and s.storage_bucket = 'dentaya-files'
        and s.storage_path = asset_path and public.can_view_dentaya_scan(s.id, s.patient_id, s.case_id)
    );
  end if;

  if folder = 'cases' and kind in ('scans','lab-scans') and editing then
    resource_id := split_part(asset_path, '/', 2)::uuid;
    return exists (
      select 1 from public.cases c
      where c.id = resource_id and public.can_record_dentaya_scan(
        case when kind = 'lab-scans' then c.lab_org_id else c.clinic_org_id end, c.patient_id, c.id
      )
    );
  end if;

  return true;
exception when invalid_text_representation then
  return false;
end;
$$;

revoke all on function public.can_access_dentaya_scan_asset(text, boolean) from public, anon;
grant execute on function public.can_access_dentaya_scan_asset(text, boolean) to authenticated;

-- Restrictive policies compose with the existing case, patient, courier and owner checks.
create policy dentaya_scan_asset_read_scope on storage.objects as restrictive
for select to authenticated using (bucket_id <> 'dentaya-files' or public.can_access_dentaya_scan_asset(name, false));
create policy dentaya_scan_asset_insert_scope on storage.objects as restrictive
for insert to authenticated with check (bucket_id <> 'dentaya-files' or public.can_access_dentaya_scan_asset(name, true));
create policy dentaya_scan_asset_update_scope on storage.objects as restrictive
for update to authenticated
using (bucket_id <> 'dentaya-files' or public.can_access_dentaya_scan_asset(name, true))
with check (bucket_id <> 'dentaya-files' or public.can_access_dentaya_scan_asset(name, true));
create policy dentaya_scan_asset_delete_scope on storage.objects as restrictive
for delete to authenticated using (bucket_id <> 'dentaya-files' or public.can_access_dentaya_scan_asset(name, true));

create policy dentaya_scan_attachment_read_scope on public.attachments as restrictive
for select to authenticated using (storage_bucket <> 'dentaya-files' or public.can_access_dentaya_scan_asset(storage_path, false));
create policy dentaya_scan_attachment_insert_scope on public.attachments as restrictive
for insert to authenticated with check (storage_bucket <> 'dentaya-files' or public.can_access_dentaya_scan_asset(storage_path, true));
