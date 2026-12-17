-- Changes are versioned per field. Acknowledging one snapshot cannot clear later edits.
alter table public.leads add column hubspot_pending jsonb not null default '{}';
alter table public.lead_activities add column hubspot_historical boolean not null default true;
alter table public.lead_activities alter column hubspot_historical set default false;

create table public.hubspot_export_locks (
  organization_id uuid primary key references public.organizations on delete cascade,
  owner uuid not null, expires_at timestamptz not null
);
create table public.hubspot_contact_creations (
  lead_id uuid primary key references public.leads on delete cascade,
  portal_id text not null, contact_id text
);
alter table public.hubspot_export_locks enable row level security;
alter table public.hubspot_contact_creations enable row level security;
revoke all on public.hubspot_export_locks, public.hubspot_contact_creations from public, anon, authenticated;
grant all on public.hubspot_export_locks, public.hubspot_contact_creations to service_role;

create function public.track_hubspot_fields() returns trigger language plpgsql set search_path = '' as $$
declare
  field text;
  previous jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}' end;
  incoming jsonb := to_jsonb(new);
begin
  if current_user = 'service_role' or
    (current_user = 'postgres' and tg_op = 'UPDATE' and old.hubspot_pending is distinct from new.hubspot_pending) then
    if tg_op = 'UPDATE' and old.hubspot_pending <> '{}' and new.crm_last_synced_at is distinct from old.crm_last_synced_at then
      raise exception 'Export pending edits before importing this contact.';
    end if;
    return new;
  end if;
  new.hubspot_pending := coalesce(previous->'hubspot_pending', '{}'::jsonb);
  foreach field in array array['name','company','title','phone','email','location','source','notes','status'] loop
    if previous->field is distinct from incoming->field then
      new.hubspot_pending := new.hubspot_pending || jsonb_build_object(field,gen_random_uuid());
    end if;
  end loop;
  return new;
end $$;
create trigger track_hubspot_fields before insert or update on public.leads
for each row execute function public.track_hubspot_fields();

create function public.ack_hubspot_fields(workspace uuid, contact uuid, versions jsonb)
returns void language sql set search_path = '' as $$
  update public.leads l set hubspot_pending = l.hubspot_pending - array(
    select key from jsonb_each(versions) where l.hubspot_pending->key = value
  ) where l.organization_id = workspace and l.id = contact;
$$;
revoke all on function public.ack_hubspot_fields(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ack_hubspot_fields(uuid,uuid,jsonb) to service_role;

-- Only service-side code can read pending workspace data.
create function public.hubspot_pending_items(workspace uuid, include_history boolean)
returns jsonb language sql stable set search_path = '' as $$
  with items as (
    select a.* from public.lead_activities a
    left join public.hubspot_call_note_exports e on e.activity_id = a.id
    where a.organization_id = workspace and e.note_id is null
      and (include_history or not a.hubspot_historical)
      and (a.activity_type <> 'call' or a.metadata->>'status' in ('connected','voicemail','busy','no_answer','wrong_number','declined'))
      and coalesce(a.metadata->>'origin','') <> 'call'
      and not (a.hubspot_historical and a.activity_type in ('connected','next','lost','voicemail') and exists (
        select 1 from public.lead_activities c where c.organization_id = workspace and c.lead_id = a.lead_id
          and c.activity_type = 'call' and c.metadata->>'status' <> 'initiated'
          and c.created_at between a.created_at - interval '2 seconds' and a.created_at + interval '2 seconds'
          and a.activity_type = case c.metadata->>'status' when 'connected' then 'connected' when 'voicemail' then 'voicemail'
          when 'wrong_number' then 'lost' when 'declined' then 'lost' else 'next' end
      ))
  )
  select coalesce(jsonb_agg(jsonb_build_object('lead',to_jsonb(l),'link',to_jsonb(k),'activities',coalesce(x.activities,'[]')) order by l.id),'[]')
  from public.leads l left join public.crm_contact_links k
    on k.organization_id = workspace and k.provider = 'hubspot' and k.lead_id = l.id
  left join lateral (select jsonb_agg(to_jsonb(i) order by i.id) activities from items i where i.lead_id::text=l.id::text) x on true
  where l.organization_id = workspace and (l.hubspot_pending <> '{}' or x.activities is not null or
    (k.id is null and coalesce(l.crm_source,'') not in ('salesforce','hubspot')));
$$;
revoke all on function public.hubspot_pending_items(uuid,boolean) from public,anon,authenticated;
grant execute on function public.hubspot_pending_items(uuid,boolean) to service_role;
