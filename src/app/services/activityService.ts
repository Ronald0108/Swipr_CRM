import { supabase } from '../../lib/supabase';
import type { ActivityFilter, ActivityType, LeadActivity } from '../types/activity';

interface LeadActivityRow {
  id: string;
  user_id: string;
  organization_id: string;
  lead_id: string;
  activity_type: ActivityType;
  created_at: string;
  metadata: Record<string, unknown> | null;
}

export interface GmailLeadMessage {
  id: string;
  lead_id: string;
  direction: 'sent' | 'received';
  from_address: string;
  to_addresses: string[];
  subject: string;
  sent_at: string;
  thread_id: string;
}

function mapRowToLeadActivity(row: LeadActivityRow): LeadActivity {
  return {
    id: row.id,
    userId: row.user_id,
    leadId: row.lead_id,
    activityType: row.activity_type,
    createdAt: row.created_at,
    metadata: row.metadata ?? {},
  };
}

function applyFilter(query: any, filter: ActivityFilter) {
  if (filter === 'statuses') return query.in('activity_type', ['connected', 'lost', 'voicemail', 'next']);
  if (filter === 'calls') return query.eq('activity_type', 'call');
  if (filter === 'emails') return query.eq('activity_type', 'email');
  return query;
}

export async function fetchRecentActivities(organizationId: string, limit = 50) {
  const { data, error } = await supabase
    .from('lead_activities')
    .select('*')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw error;

  return ((data as LeadActivityRow[] | null) ?? []).map(mapRowToLeadActivity);
}

export async function fetchLeadActivities(organizationId: string, leadId: string, filter: ActivityFilter = 'all', limit = 100) {
  let query = supabase
    .from('lead_activities')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('lead_id', leadId);

  query = applyFilter(query, filter);

  const { data, error } = await query.order('created_at', { ascending: false }).limit(limit);

  if (error) throw error;

  return ((data as LeadActivityRow[] | null) ?? []).map(mapRowToLeadActivity);
}

export async function fetchGmailLeadMessages(organizationId: string, leadId: string, limit = 200) {
  const { data, error } = await supabase
    .from('gmail_messages')
    .select('id, lead_id, direction, from_address, to_addresses, subject, sent_at, thread_id')
    .eq('organization_id', organizationId)
    .eq('lead_id', leadId)
    .order('sent_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data as GmailLeadMessage[] | null) ?? [];
}

export async function readGmailLeadMessage(
  organizationId: string,
  leadId: string,
  messageId: string,
  signal: AbortSignal,
) {
  const { data, error } = await supabase.functions.invoke<{ text: string }>('gmail-read-message', {
    body: { organizationId, leadId, messageId },
    signal,
  });
  if (error) {
    const response = error.context;
    const details = response instanceof Response ? await response.json().catch(() => null) : null;
    throw new Error(typeof details?.error === 'string' ? details.error : error.message);
  }
  if (typeof data?.text !== 'string') throw new Error('Gmail returned an invalid response.');
  return data.text;
}

export async function pushHubSpotCallOutcome(organizationId: string, leadId: string, activityId: string) {
  const { data, error } = await supabase.functions.invoke<{ status: 'synced' | 'already_synced' }>(
    'hubspot-push-call-outcome',
    { body: { organizationId, leadId, activityId } },
  );
  if (error) {
    const details = error.context instanceof Response ? await error.context.json().catch(() => null) : null;
    throw new Error(typeof details?.error === 'string' ? details.error : error.message);
  }
  if (data?.status !== 'synced' && data?.status !== 'already_synced') {
    throw new Error('HubSpot update returned an invalid response.');
  }
  return data.status;
}

export async function insertLeadActivity(userId: string, organizationId: string, leadId: string, activityType: ActivityType, metadata: Record<string, unknown> = {}) {
  const { data, error } = await supabase
    .from('lead_activities')
    .insert({
      user_id: userId,
      organization_id: organizationId,
      lead_id: leadId,
      activity_type: activityType,
      metadata,
    })
    .select('*')
    .single();

  if (error) throw error;

  return mapRowToLeadActivity(data as LeadActivityRow);
}

export async function deleteLeadActivity(activityId: string) {
  const { error } = await supabase
    .from('lead_activities')
    .delete()
    .eq('id', activityId);

  if (error) throw error;
}
