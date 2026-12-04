-- Existing organization data is preserved. Extra memberships require an email-bound invitation.
begin;

alter table public.organizations drop constraint organizations_org_type_check;
alter table public.organizations add constraint organizations_org_type_check
  check (org_type in ('clinic', 'laboratory', 'academic', 'courier'));

drop index if exists public.memberships_one_active_org_per_user_idx;
create index memberships_active_user_org_idx on public.memberships (user_id, organization_id)
  where status = 'active';

create or replace function public.create_my_organization(p_name text, p_org_type text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org_id uuid := gen_random_uuid();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if p_org_type is null or p_org_type not in ('clinic', 'laboratory', 'academic', 'courier') then
    raise exception 'Invalid organization type';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 120 then
    raise exception 'Organization name must be 2 to 120 characters';
  end if;

  -- Serialize first-organization creation with invitation acceptance for the same account.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  if exists (select 1 from public.memberships where user_id = v_uid and status = 'active') then
    raise exception 'User already has an active organization';
  end if;

  insert into public.organizations(id, name, slug, org_type, directory_visible, created_by)
  values (
    v_org_id,
    btrim(p_name),
    p_org_type || '-' || substr(replace(v_org_id::text, '-', ''), 1, 16),
    p_org_type,
    p_org_type = 'laboratory',
    v_uid
  );

  insert into public.memberships(organization_id, user_id, role, status)
  values (v_org_id, v_uid, 'owner', 'active');

  if p_org_type = 'laboratory' then
    insert into public.lab_profiles(organization_id) values (v_org_id);
  end if;

  return v_org_id;
end;
$$;

create function public.dentaya_workspace_team_role(p_org_type text, p_role text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    case p_org_type
      when 'clinic' then p_role in ('admin', 'dentist', 'assistant', 'viewer')
      when 'laboratory' then p_role in ('admin', 'technician', 'viewer')
      when 'academic' then p_role in ('admin', 'viewer')
      when 'courier' then p_role in ('admin', 'courier', 'viewer')
      else false
    end, false
  )
$$;
revoke all on function public.dentaya_workspace_team_role(text, text) from public, anon, authenticated;

create function public.dentaya_create_team_invite(
  p_organization_id uuid,
  p_email text,
  p_role text,
  p_expires_days integer default 7
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org_type text;
  v_actor_role text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_invite_id uuid;
  v_expires_at timestamptz;
begin
  select m.role, o.org_type into v_actor_role, v_org_type
  from public.memberships m
  join public.organizations o on o.id = m.organization_id
  where m.organization_id = p_organization_id and m.user_id = v_uid and m.status = 'active'
    and m.role in ('owner', 'admin')
  for share of m;
  if not found then
    raise exception 'Administrator access required';
  end if;
  if char_length(v_email) not between 3 and 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Invalid email';
  end if;
  if not public.dentaya_workspace_team_role(v_org_type, p_role) then
    raise exception 'Role is not valid for this organization';
  end if;
  if p_role = 'admin' and v_actor_role <> 'owner' then
    raise exception 'Only owner can manage administrators';
  end if;

  -- Reissuing to the same org and address leaves exactly one pending invitation.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':' || v_email, 0));
  update public.organization_invites
  set revoked_at = now()
  where organization_id = p_organization_id and lower(email) = v_email
    and accepted_at is null and revoked_at is null;

  v_expires_at := now() + make_interval(days => greatest(1, least(coalesce(p_expires_days, 7), 30)));
  insert into public.organization_invites(organization_id, email, role, token_hash, expires_at, invited_by)
  values (p_organization_id, v_email, p_role, encode(extensions.digest(v_token, 'sha256'), 'hex'), v_expires_at, v_uid)
  returning id into v_invite_id;

  return jsonb_build_object(
    'invite_id', v_invite_id,
    'organization_id', p_organization_id,
    'email', v_email,
    'role', p_role,
    'token', v_token,
    'expires_at', v_expires_at
  );
end;
$$;

-- Installed clients using the earlier RPC can continue in a single-workspace account.
create or replace function public.dentaya_create_team_invite(
  p_email text,
  p_role text,
  p_expires_days integer default 7
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
begin
  select organization_id into v_org_id
  from public.memberships where user_id = auth.uid() and status = 'active'
  and (select count(*) from public.memberships where user_id = auth.uid() and status = 'active') = 1;
  if not found then
    raise exception 'Select an organization before inviting members';
  end if;
  return public.dentaya_create_team_invite(v_org_id, p_email, p_role, p_expires_days);
end;
$$;

create or replace function public.dentaya_accept_team_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_email_confirmed_at timestamptz;
  v_invite public.organization_invites%rowtype;
  v_org_name text;
  v_org_type text;
  v_member_role text;
  v_member_status text;
  v_existing boolean;
  v_token text := lower(btrim(coalesce(p_token, '')));
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if v_token !~ '^[0-9a-f]{48}$' then raise exception 'Invite is invalid or expired'; end if;
  select lower(email), email_confirmed_at into v_email, v_email_confirmed_at from auth.users where id = v_uid;
  if v_email is null then raise exception 'Authentication required'; end if;
  if v_email_confirmed_at is null then raise exception 'A confirmed email address is required'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  select * into v_invite
  from public.organization_invites
  where token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex')
  for update;

  if not found or v_invite.revoked_at is not null
    or (v_invite.accepted_at is null and v_invite.expires_at <= now())
    or (v_invite.accepted_at is not null and v_invite.accepted_by is distinct from v_uid) then
    raise exception 'Invite is invalid or expired';
  end if;
  if lower(v_invite.email) is distinct from v_email then
    raise exception 'Invite email does not match signed-in user';
  end if;

  select name, org_type into v_org_name, v_org_type
  from public.organizations where id = v_invite.organization_id;

  select role, status into v_member_role, v_member_status
  from public.memberships
  where organization_id = v_invite.organization_id and user_id = v_uid
  for update;
  v_existing := found;

  if v_existing then
    if v_member_status <> 'active' then raise exception 'Membership is inactive'; end if;
  else
    if v_invite.accepted_at is not null then raise exception 'Invite has already been used'; end if;
    if not public.dentaya_workspace_team_role(v_org_type, v_invite.role)
      or not exists (
        select 1 from public.memberships
        where organization_id = v_invite.organization_id and user_id = v_invite.invited_by and status = 'active'
          and (role = 'owner' or (role = 'admin' and v_invite.role <> 'admin'))
      ) then
      raise exception 'Invite is invalid or expired';
    end if;

    insert into public.memberships(organization_id, user_id, role, status)
    values (v_invite.organization_id, v_uid, v_invite.role, 'active');
    v_member_role := v_invite.role;
  end if;

  update public.organization_invites
  set accepted_at = now(), accepted_by = v_uid
  where id = v_invite.id and accepted_at is null;

  return jsonb_build_object(
    'organization_id', v_invite.organization_id,
    'organization_name', v_org_name,
    'role', v_member_role,
    'already_accepted', v_existing
  );
end;
$$;

create function public.dentaya_team_members(p_organization_id uuid)
returns table(membership_id uuid, user_id uuid, full_name text, email text, role text, status text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.user_id, coalesce(p.full_name, 'DentAYA Kullanıcısı'), p.email, m.role, m.status, m.created_at
  from public.memberships m
  left join public.profiles p on p.id = m.user_id
  where m.organization_id = p_organization_id
    and public.is_org_role(p_organization_id, array['owner', 'admin'])
  order by case when m.role = 'owner' then 0 else 1 end, p.full_name nulls last, m.id;
$$;

create or replace function public.dentaya_team_members()
returns table(membership_id uuid, user_id uuid, full_name text, email text, role text, status text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select team.*
  from public.memberships m
  cross join lateral public.dentaya_team_members(m.organization_id) team
  where m.user_id = auth.uid() and m.status = 'active'
    and (select count(*) from public.memberships where user_id = auth.uid() and status = 'active') = 1;
$$;

create or replace function public.dentaya_set_team_member_status(p_membership_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.memberships%rowtype;
  v_actor_role text;
begin
  if p_status is null or p_status not in ('active', 'suspended') then raise exception 'Invalid status'; end if;
  select * into v_target from public.memberships where id = p_membership_id for update;
  select role into v_actor_role from public.memberships
  where organization_id = v_target.organization_id and user_id = auth.uid() and status = 'active';
  if not found or v_actor_role not in ('owner', 'admin') then raise exception 'Administrator access required'; end if;
  if v_target.role = 'owner' then raise exception 'Owner cannot be suspended'; end if;
  if v_actor_role = 'admin' and v_target.role = 'admin' then raise exception 'Only owner can manage administrators'; end if;
  update public.memberships set status = p_status where id = p_membership_id;
end;
$$;

create or replace function public.dentaya_set_team_member_role(p_membership_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.memberships%rowtype;
  v_org_type text;
begin
  select * into v_target from public.memberships where id = p_membership_id for update;
  if not found or not public.is_org_role(v_target.organization_id, array['owner']) then
    raise exception 'Owner access required';
  end if;
  if v_target.role = 'owner' then raise exception 'Owner role cannot be reassigned'; end if;
  select org_type into v_org_type from public.organizations where id = v_target.organization_id;
  if not public.dentaya_workspace_team_role(v_org_type, p_role) then
    raise exception 'Role is not valid for this organization';
  end if;
  update public.memberships set role = p_role where id = p_membership_id;
end;
$$;

revoke all on function public.dentaya_create_team_invite(uuid, text, text, integer) from public, anon;
revoke all on function public.dentaya_team_members(uuid) from public, anon;
grant execute on function public.dentaya_create_team_invite(uuid, text, text, integer) to authenticated;
grant execute on function public.dentaya_team_members(uuid) to authenticated;

-- The shared owner/admin role names do not grant another workspace's clinical capabilities.
create function public.dentaya_has_workspace_access(
  p_organization_id uuid, p_org_type text, p_roles text[] default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = p_organization_id and o.org_type = p_org_type
      and m.user_id = (select auth.uid()) and m.status = 'active'
      and (p_roles is null or m.role = any(p_roles))
  );
$$;
revoke all on function public.dentaya_has_workspace_access(uuid, text, text[]) from public, anon;
grant execute on function public.dentaya_has_workspace_access(uuid, text, text[]) to authenticated;

create or replace function public.can_access_case(target_case_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.cases c where c.id = target_case_id and (
      public.dentaya_has_workspace_access(c.clinic_org_id, 'clinic')
      or public.dentaya_has_workspace_access(c.lab_org_id, 'laboratory')
    )
  );
$$;

create or replace function public.can_access_patient(target_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.patients p where p.id = target_patient_id
      and public.dentaya_has_workspace_access(p.owning_org_id, 'clinic')
  ) or exists (
    select 1 from public.cases c
    join public.patients p on p.id = c.patient_id and p.owning_org_id = c.clinic_org_id
    where c.patient_id = target_patient_id
      and public.dentaya_has_workspace_access(c.lab_org_id, 'laboratory')
  );
$$;

alter policy patients_insert_clinic on public.patients
  with check (
    public.dentaya_has_workspace_access(owning_org_id, 'clinic', array['owner', 'admin', 'dentist', 'assistant'])
    and created_by = (select auth.uid())
  );
alter policy patients_update_clinic on public.patients
  using (public.dentaya_has_workspace_access(owning_org_id, 'clinic', array['owner', 'admin', 'dentist', 'assistant']))
  with check (public.dentaya_has_workspace_access(owning_org_id, 'clinic', array['owner', 'admin', 'dentist', 'assistant']));

alter policy cases_select_participants on public.cases using (
  public.dentaya_has_workspace_access(clinic_org_id, 'clinic')
  or public.dentaya_has_workspace_access(lab_org_id, 'laboratory')
);
alter policy cases_insert_clinic on public.cases with check (
  public.dentaya_has_workspace_access(clinic_org_id, 'clinic', array['owner', 'admin', 'dentist', 'assistant'])
  and created_by = (select auth.uid())
  and exists (select 1 from public.patients p where p.id = cases.patient_id and p.owning_org_id = cases.clinic_org_id)
  and (lab_org_id is null or exists (
    select 1 from public.organizations o where o.id = cases.lab_org_id and o.org_type = 'laboratory'
  ))
);
alter policy cases_update_participants on public.cases
  using (
    public.dentaya_has_workspace_access(clinic_org_id, 'clinic', array['owner', 'admin', 'dentist', 'assistant'])
    or public.dentaya_has_workspace_access(lab_org_id, 'laboratory', array['owner', 'admin', 'technician'])
  )
  with check (
    public.dentaya_has_workspace_access(clinic_org_id, 'clinic', array['owner', 'admin', 'dentist', 'assistant'])
    or public.dentaya_has_workspace_access(lab_org_id, 'laboratory', array['owner', 'admin', 'technician'])
  );

alter policy appointments_clinic_all on public.appointments
  using (public.dentaya_has_workspace_access(organization_id, 'clinic', array['owner', 'admin', 'dentist', 'assistant']))
  with check (
    public.dentaya_has_workspace_access(organization_id, 'clinic', array['owner', 'admin', 'dentist', 'assistant'])
    and exists (
      select 1 from public.patients p where p.id = appointments.patient_id and p.owning_org_id = appointments.organization_id
    )
  );

alter policy design_projects_manage_lab on public.design_projects
  using (public.dentaya_has_workspace_access(lab_org_id, 'laboratory', array['owner', 'admin', 'technician']))
  with check (
    public.dentaya_has_workspace_access(lab_org_id, 'laboratory', array['owner', 'admin', 'technician'])
    and exists (
      select 1 from public.cases c where c.id = design_projects.case_id and c.lab_org_id = design_projects.lab_org_id
    )
  );
alter policy design_versions_insert_lab on public.design_versions with check (
  exists (
    select 1 from public.design_projects p
    where p.id = design_versions.project_id
      and public.dentaya_has_workspace_access(p.lab_org_id, 'laboratory', array['owner', 'admin', 'technician'])
  )
);

alter policy clinic_case_finance_select_clinic on public.clinic_case_finance
  using (public.dentaya_has_workspace_access(clinic_org_id, 'clinic'));
alter policy lab_case_quotes_select_participants on public.lab_case_quotes using (
  public.dentaya_has_workspace_access(clinic_org_id, 'clinic')
  or public.dentaya_has_workspace_access(lab_org_id, 'laboratory')
);

-- Reviewing a lab's submitted design remains permitted for the case's clinic.
-- Writing source and output files is limited to the case's assigned laboratory.
create function public.dentaya_can_edit_case_design(p_case_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.cases c
    where c.id = p_case_id
      and public.dentaya_has_workspace_access(c.lab_org_id, 'laboratory', array['owner', 'admin', 'technician'])
  );
$$;
revoke all on function public.dentaya_can_edit_case_design(uuid) from public, anon;
grant execute on function public.dentaya_can_edit_case_design(uuid) to authenticated;

create function public.dentaya_can_write_design_object(p_path text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  if split_part(p_path, '/', 1) <> 'cases' or split_part(p_path, '/', 3) <> 'design' then
    return true;
  end if;
  return public.dentaya_can_edit_case_design(split_part(p_path, '/', 2)::uuid);
exception when invalid_text_representation then
  return false;
end;
$$;
revoke all on function public.dentaya_can_write_design_object(text) from public, anon;
grant execute on function public.dentaya_can_write_design_object(text) to authenticated;

create policy dentaya_design_object_insert_scope on storage.objects as restrictive
for insert to authenticated with check (bucket_id <> 'dentaya-files' or public.dentaya_can_write_design_object(name));
create policy dentaya_design_object_update_scope on storage.objects as restrictive
for update to authenticated
using (bucket_id <> 'dentaya-files' or public.dentaya_can_write_design_object(name))
with check (bucket_id <> 'dentaya-files' or public.dentaya_can_write_design_object(name));
create policy dentaya_design_object_delete_scope on storage.objects as restrictive
for delete to authenticated using (bucket_id <> 'dentaya-files' or public.dentaya_can_write_design_object(name));

create policy dentaya_design_attachment_insert_scope on public.attachments as restrictive
for insert to authenticated with check (
  (category <> 'design' or (
    public.dentaya_can_edit_case_design(case_id)
    and storage_bucket = 'dentaya-files'
    and split_part(storage_path, '/', 1) = 'cases'
    and split_part(storage_path, '/', 2) = case_id::text
  ))
  and (storage_bucket <> 'dentaya-files' or public.dentaya_can_write_design_object(storage_path))
);
create policy dentaya_design_attachment_delete_scope on public.attachments as restrictive
for delete to authenticated using (
  (category <> 'design' or public.dentaya_can_edit_case_design(case_id))
  and (storage_bucket <> 'dentaya-files' or public.dentaya_can_write_design_object(storage_path))
);
alter policy design_reviews_insert_lab on public.case_design_reviews
with check (
  public.dentaya_can_edit_case_design(case_id)
  and submitted_by = (select auth.uid())
  and exists (
    select 1 from public.attachments a
    where a.id = case_design_reviews.attachment_id and a.case_id = case_design_reviews.case_id
      and a.category = 'design' and a.created_by = (select auth.uid())
  )
);

commit;
