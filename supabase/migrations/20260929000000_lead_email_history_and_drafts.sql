create table public.lead_email_drafts (
  lead_id uuid not null references public.leads(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  template text not null,
  subject text not null,
  body text not null,
  primary key (lead_id, user_id)
);

alter table public.lead_email_drafts enable row level security;

create policy "Users can read their own lead drafts"
  on public.lead_email_drafts for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.leads
      where leads.id = lead_email_drafts.lead_id
        and public.user_has_org_access(leads.organization_id)
    )
  );

create policy "Users can create their own lead drafts"
  on public.lead_email_drafts for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.leads
      where leads.id = lead_email_drafts.lead_id
        and public.user_has_org_access(leads.organization_id)
    )
  );

create policy "Users can update their own lead drafts"
  on public.lead_email_drafts for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.leads
      where leads.id = lead_email_drafts.lead_id
        and public.user_has_org_access(leads.organization_id)
    )
  );

revoke all on public.lead_email_drafts from anon, authenticated;
grant select, insert, update on public.lead_email_drafts to authenticated;

alter table public.gmail_messages
  drop constraint gmail_messages_connection_id_gmail_message_id_key,
  add unique (connection_id, gmail_message_id, lead_id);
