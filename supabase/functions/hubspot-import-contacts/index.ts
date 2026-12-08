import {
  createSyncRun,
  fetchAllHubSpotContacts,
  fetchHubSpotContactPropertyNames,
  finishSyncRun,
  getActiveConnection,
  getAuthenticatedUser,
  hubspotContactToLeadPayload,
  jsonResponse,
  optionsResponse,
  refreshHubSpotToken,
  updateConnectionSyncTime,
} from '../_shared/hubspot.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse();

  let runId: string | null = null;
  const result = { created: 0, updated: 0, skipped: 0, failed: 0, errors: [] as string[] };

  try {
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const organizationId = body.organizationId;
    if (!organizationId) throw new Error('Missing organizationId');

    const { supabase, user } = await getAuthenticatedUser(req);

    const { data: member } = await supabase.from('organization_members').select('id').eq('organization_id', organizationId).eq('user_id', user.id).maybeSingle();
    if (!member) throw new Error('Unauthorized for this organization.');

    const connection = await getActiveConnection(organizationId);
    const syncRun = await createSyncRun(user.id, organizationId, connection.id, 'import');
    runId = syncRun.id;

    const accessToken = await refreshHubSpotToken(connection.id);
    const propertyNames = await fetchHubSpotContactPropertyNames(accessToken);
    const contacts = await fetchAllHubSpotContacts(accessToken, propertyNames);

    const importedLeadIds = new Set<string>();
    for (const contact of contacts) {
      try {
        const remoteUpdatedAt = contact.updatedAt ?? contact.properties?.lastmodifieddate ?? null;
        const { data: existingLink } = await supabase
          .from('crm_contact_links')
          .select('*, leads(*)')
          .eq('organization_id', organizationId)
          .eq('provider', 'hubspot')
          .eq('external_contact_id', contact.id)
          .maybeSingle();

        const payload = hubspotContactToLeadPayload(contact, organizationId, user.id);

        if (existingLink?.lead_id) {
          const localUpdatedAt = existingLink.leads?.local_updated_at ? new Date(existingLink.leads.local_updated_at).getTime() : 0;
          const remoteTime = remoteUpdatedAt ? new Date(remoteUpdatedAt).getTime() : 0;

          if (localUpdatedAt > remoteTime) {
            importedLeadIds.add(existingLink.lead_id);
            result.skipped += 1;
            continue;
          }

          const { error } = await supabase
            .from('leads')
            .update(payload)
            .eq('id', existingLink.lead_id)
            .eq('organization_id', organizationId);
          if (error) throw error;

          await supabase
            .from('crm_contact_links')
            .update({ remote_updated_at: remoteUpdatedAt, last_synced_at: new Date().toISOString(), updated_at: new Date().toISOString() })
            .eq('id', existingLink.id);

          importedLeadIds.add(existingLink.lead_id);
          result.updated += 1;
          continue;
        }

        const email = contact.properties?.email;
        const { data: matchingLead } = email
          ? await supabase.from('leads').select('*').eq('organization_id', organizationId).eq('email', email).maybeSingle()
          : { data: null };

        const leadId = matchingLead?.id;
        if (leadId) {
          const { error } = await supabase
            .from('leads')
            .update(payload)
            .eq('id', leadId)
            .eq('organization_id', organizationId);
          if (error) throw error;
          importedLeadIds.add(leadId);
          result.updated += 1;
        } else {
          const { data: createdLead, error } = await supabase.from('leads').insert(payload).select('*').single();
          if (error) throw error;
          importedLeadIds.add(createdLead.id);
          result.created += 1;
          await supabase.from('crm_contact_links').insert({
            organization_id: organizationId,
            user_id: user.id,
            lead_id: createdLead.id,
            provider: 'hubspot',
            external_contact_id: contact.id,
            remote_updated_at: remoteUpdatedAt,
            last_synced_at: new Date().toISOString(),
          });
          continue;
        }

        await supabase.from('crm_contact_links').upsert({
          organization_id: organizationId,
          user_id: user.id,
          lead_id: leadId,
          provider: 'hubspot',
          external_contact_id: contact.id,
          remote_updated_at: remoteUpdatedAt,
          last_synced_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'organization_id,provider,external_contact_id' });
      } catch (error) {
        result.failed += 1;
        result.errors.push(error instanceof Error ? error.message : 'Failed to import contact.');
      }
    }

    await updateConnectionSyncTime(connection.id);
    await finishSyncRun(runId, result);
    return jsonResponse({ result, importedLeadIds: [...importedLeadIds] });
  } catch (error) {
    result.failed += 1;
    result.errors.push(error instanceof Error ? error.message : 'HubSpot import failed.');
    if (runId) await finishSyncRun(runId, result, 'error');
    return jsonResponse({ error: result.errors[0], result }, 400);
  }
});
