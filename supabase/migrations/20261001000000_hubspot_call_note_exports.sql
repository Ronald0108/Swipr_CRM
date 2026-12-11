alter table public.crm_contact_links add column hubspot_portal_id text;

create table public.hubspot_call_note_exports (
  activity_id uuid primary key references public.lead_activities(id) on delete cascade,
  portal_id text not null,
  contact_id text not null,
  note_id text
);

alter table public.hubspot_call_note_exports enable row level security;
revoke all on public.hubspot_call_note_exports from anon, authenticated;
grant select, insert, update, delete on public.hubspot_call_note_exports to service_role;
