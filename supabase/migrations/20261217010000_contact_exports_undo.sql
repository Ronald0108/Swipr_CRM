alter table public.crm_contact_links add column snapshot_account text, add column contact_snapshot jsonb;
create table public.contact_creations (
  organization_id uuid references public.organizations on delete cascade,
  provider text, account text, lead_id uuid references public.leads on delete cascade,
  remote_id text, primary key(organization_id,provider,account,lead_id)
);
insert into public.contact_creations
select l.organization_id,'hubspot',c.portal_id,c.lead_id,c.contact_id
from public.hubspot_contact_creations c join public.leads l on l.id=c.lead_id;
create table public.file_export_state (
  organization_id uuid references public.organizations on delete cascade,
  user_id uuid references auth.users on delete cascade,
  hashes jsonb not null, primary key(organization_id,user_id)
);
alter table public.file_export_state enable row level security;
create policy own_exports on public.file_export_state for all to authenticated
using (user_id=auth.uid() and public.user_has_org_access(organization_id))
with check (user_id=auth.uid() and public.user_has_org_access(organization_id));
grant select,insert,update on public.file_export_state to authenticated;

create table public.dashboard_undo (
  organization_id uuid references public.organizations on delete cascade,
  user_id uuid references auth.users on delete cascade,
  lead_id uuid references public.leads on delete cascade,
  token uuid default gen_random_uuid(), field text, previous text, expected text,
  activities uuid[], saved_at timestamptz default clock_timestamp(),
  primary key(organization_id,user_id)
);
alter table public.dashboard_undo enable row level security;
alter table public.contact_creations enable row level security;
revoke all on public.dashboard_undo,public.contact_creations from public,anon,authenticated;
grant all on public.dashboard_undo,public.contact_creations to service_role;

-- Invalidate a stale undo even if a later edit restores the same value.
create function public.invalidate_changed_field() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.dashboard_undo where lead_id=new.id and field is not null
    and to_jsonb(old)->field is distinct from to_jsonb(new)->field;
  return new;
end $$;
create trigger invalidate_changed_field after update on public.leads
for each row execute function public.invalidate_changed_field();


create function public.dashboard_action(workspace uuid, contact uuid, kind text,
  field_name text default null, field_value text default null, details jsonb default null,
  undo_token uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  rec public.dashboard_undo;
  original text;
  ids uuid[] := '{}';
  entry uuid;
  affected integer;
  target public.lead_activities.lead_id%type := contact;
begin
  if actor is null or not public.user_has_org_access(workspace) then raise exception 'Workspace access denied'; end if;
  perform pg_advisory_xact_lock(hashtextextended(workspace::text,1));
  select to_jsonb(l)->>field_name into original from public.leads l
    where id=contact and organization_id=workspace for update;
  if not found then raise exception 'Lead unavailable'; end if;
  if kind='undo' then
    select * into rec from public.dashboard_undo where organization_id=workspace and user_id=actor
      and token=undo_token and lead_id=contact for update;
    if not found then raise exception 'This change can no longer be undone.'; end if;
    perform 1 from public.lead_activities where id=any(rec.activities) for update;
    if exists(select from public.hubspot_export_locks where organization_id=workspace and expires_at>now())
      or exists(select from public.hubspot_call_note_exports where activity_id=any(rec.activities))
      or exists(select from public.lead_activities where organization_id=workspace and lead_id=target
        and created_at>rec.saved_at and activity_type in ('connected','voicemail','lost','next','notes'))
      or (select count(*) from public.lead_activities where id=any(rec.activities))<>cardinality(rec.activities)
      then raise exception 'Lead changed or already submitted.'; end if;
    if rec.field is not null then
      execute format('update public.leads set %I=$1 where id=$2 and organization_id=$3 and %I is not distinct from $4',rec.field,rec.field)
        using rec.previous,contact,workspace,rec.expected;
      get diagnostics affected = row_count;
      if affected<>1 then
        raise exception 'This field has changed.';
      end if;
    end if;
    delete from public.lead_activities where id=any(rec.activities) and user_id=actor and organization_id=workspace;
    delete from public.dashboard_undo where token=undo_token;
    return undo_token;
  end if;
  if kind is null or kind not in ('edit','notes','connected','lost','next','voicemail') then raise exception 'Invalid action'; end if;
  if kind in ('notes','edit') then
    if field_name is null or field_name not in ('name','title','company','phone','email','location','notes')
      or field_value is null then raise exception 'Invalid field'; end if;
    execute format('update public.leads set %I=$1 where id=$2',field_name) using field_value,contact;
  else
    field_name := null;
  end if;
  if details is not null then
    insert into public.lead_activities(organization_id,user_id,lead_id,activity_type,metadata)
    values(workspace,actor,target,'call',details) returning id into entry;
    ids := array_append(ids,entry);
  end if;
  if kind<>'edit' then
    insert into public.lead_activities(organization_id,user_id,lead_id,activity_type,metadata)
    values(workspace,actor,target,kind,case when details is not null then '{"origin":"call"}'::jsonb
      when kind='notes' then jsonb_build_object('notes',field_value) else '{}'::jsonb end) returning id into entry;
    ids := array_append(ids,entry);
  end if;
  delete from public.dashboard_undo where organization_id=workspace and user_id=actor;
  insert into public.dashboard_undo(organization_id,user_id,lead_id,field,previous,expected,activities)
    values(workspace,actor,contact,field_name,original,field_value,ids) returning token into entry;
  return entry;
end $$;
revoke all on function public.dashboard_action from public,anon;
grant execute on function public.dashboard_action to authenticated;

create function public.lock_contact_workspace() returns trigger language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text,1));
  return new;
end $$;
create trigger serialize_undo before insert on public.hubspot_export_locks
for each row execute function public.lock_contact_workspace();

create function public.invalidate_sent_edit() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.dashboard_undo where organization_id=new.organization_id and lead_id=new.lead_id
    and field is not null and new.contact_snapshot->>field=expected;
  return new;
end $$;
create trigger sent_edit after insert or update of contact_snapshot on public.crm_contact_links
for each row execute function public.invalidate_sent_edit();

create function public.can_undo(undo_token uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.dashboard_undo u where u.user_id=auth.uid() and token=undo_token
    and not exists(select from public.hubspot_call_note_exports where activity_id=any(u.activities)));
$$;
revoke all on function public.can_undo from public,anon;
grant execute on function public.can_undo to authenticated;
