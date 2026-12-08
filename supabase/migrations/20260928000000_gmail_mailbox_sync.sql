create table if not exists public.gmail_mailbox_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email_address text not null,
  status text not null default 'active' check (status in ('active', 'error', 'disconnected')),
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  last_sync_count integer not null default 0,
  last_sync_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id)
);

create table if not exists public.gmail_mailbox_tokens (
  connection_id uuid primary key references public.gmail_mailbox_connections(id) on delete cascade,
  access_token_ciphertext text not null,
  access_token_iv text not null,
  refresh_token_ciphertext text not null,
  refresh_token_iv text not null,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.gmail_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  redirect_to text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.gmail_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  connection_id uuid not null references public.gmail_mailbox_connections(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  gmail_message_id text not null,
  thread_id text not null,
  direction text not null check (direction in ('sent', 'received')),
  from_address text not null default '',
  to_addresses text[] not null default '{}',
  subject text not null default '',
  sent_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (connection_id, gmail_message_id)
);

create index if not exists idx_gmail_messages_org_lead_sent
  on public.gmail_messages (organization_id, lead_id, sent_at desc);

alter table public.gmail_mailbox_connections enable row level security;
alter table public.gmail_mailbox_tokens enable row level security;
alter table public.gmail_oauth_states enable row level security;
alter table public.gmail_messages enable row level security;

create policy "Members can view organization Gmail connections"
  on public.gmail_mailbox_connections for select
  using (public.user_has_org_access(organization_id) or public.is_site_admin());

create policy "Members can view matched Gmail metadata"
  on public.gmail_messages for select
  using (public.user_has_org_access(organization_id) or public.is_site_admin());

grant select on public.gmail_mailbox_connections to authenticated;
grant select on public.gmail_messages to authenticated;
grant all on public.gmail_mailbox_connections to service_role;
grant all on public.gmail_mailbox_tokens to service_role;
grant all on public.gmail_oauth_states to service_role;
grant all on public.gmail_messages to service_role;
revoke all on public.gmail_mailbox_tokens from anon, authenticated;
revoke all on public.gmail_oauth_states from anon, authenticated;
