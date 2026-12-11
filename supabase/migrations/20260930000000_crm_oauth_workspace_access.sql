-- OAuth callbacks identify the user from server-stored state, without a user JWT.
create function public.user_has_org_access_for_oauth(org_id uuid, user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members om
    join public.organizations o on o.id = om.organization_id
    join public.users u on u.id = om.user_id
    where om.organization_id = $1
      and om.user_id = $2
      and om.status = 'active'
      and o.status = 'active'
      and u.status = 'active'
  );
$$;

revoke all on function public.user_has_org_access_for_oauth(uuid, uuid) from public, anon, authenticated;
grant execute on function public.user_has_org_access_for_oauth(uuid, uuid) to service_role;

create or replace function public.user_has_org_access(org_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select public.user_has_org_access_for_oauth($1, auth.uid());
$$;
