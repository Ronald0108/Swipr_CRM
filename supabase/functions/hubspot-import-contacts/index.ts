import { assertCrmWorkspaceAccess, CrmWorkspaceAccessError } from "../_shared/crm-workspace-access.ts";
import {
  createSyncRun,
  fetchAllHubSpotContacts,
  fetchHubSpotContactPropertyNames,
  finishSyncRun,
  getActiveConnection,
  getAuthenticatedUser,
  getHubSpotIdentity,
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

    const { supabase, user, authorization } = await getAuthenticatedUser(req);

    await assertCrmWorkspaceAccess(authorization, organizationId);

    const connection = await getActiveConnection(organizationId);
    const syncRun = await createSyncRun(user.id, organizationId, connection.id, 'import');
    runId = String(syncRun.id);

    const accessToken = await refreshHubSpotToken(connection.id);
    const propertyNames = await fetchHubSpotContactPropertyNames(accessToken);
    const contacts = await fetchAllHubSpotContacts(accessToken, propertyNames);

    const portalId = String(connection.portal_id ?? '');
    if (!portalId) throw new Error('Reconnect HubSpot to verify the linked account.');
    const identity = await getHubSpotIdentity(accessToken);
    if (String(identity.hub_id ?? identity.hubId) !== portalId) throw new Error('HubSpot account changed.');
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
          .maybeSingle().throwOnError();

        const payload = hubspotContactToLeadPayload(contact, organizationId, user.id);

        if (existingLink?.lead_id) {
          if (existingLink.hubspot_portal_id && existingLink.hubspot_portal_id !== portalId) {
            throw new Error('This lead is linked to a different HubSpot account.');
          }
          if (!existingLink.hubspot_portal_id) {
            const { error: linkError } = await supabase.from('crm_contact_links')
              .update({ hubspot_portal_id: portalId })
              .eq('id', existingLink.id).is('hubspot_portal_id', null);
            if (linkError) throw linkError;
          }
          const localUpdatedAt = existingLink.leads?.local_updated_at ? new Date(existingLink.leads.local_updated_at).getTime() : 0;
          const remoteTime = remoteUpdatedAt ? new Date(remoteUpdatedAt).getTime() : 0;

          if (Object.keys(existingLink.leads?.hubspot_pending ?? {}).length || localUpdatedAt > remoteTime) {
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
            .eq('id', existingLink.id).throwOnError();

          importedLeadIds.add(existingLink.lead_id);
          result.updated += 1;
          continue;
        }

        const email = contact.properties?.email;
        const { data: matchingLead } = email
          ? await supabase.from('leads').select('*').eq('organization_id', organizationId).eq('email', email).maybeSingle().throwOnError()
          : { data: null };

        const leadId = matchingLead?.id;
        if (leadId) {
          if (Object.keys(matchingLead.hubspot_pending ?? {}).length) {
            result.skipped += 1;
            continue;
          }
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
            hubspot_portal_id: portalId,
            remote_updated_at: remoteUpdatedAt,
            last_synced_at: new Date().toISOString(),
          }).throwOnError();
          continue;
        }

        await supabase.from('crm_contact_links').upsert({
          organization_id: organizationId,
          user_id: user.id,
          lead_id: leadId,
          provider: 'hubspot',
          external_contact_id: contact.id,
          hubspot_portal_id: portalId,
          remote_updated_at: remoteUpdatedAt,
          last_synced_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'organization_id,provider,external_contact_id' }).throwOnError();
      } catch (error) {
        result.failed += 1;
        result.errors.push(error instanceof Error ? error.message : 'Failed to import contact.');
      }
    }

    await updateConnectionSyncTime(connection.id);
    await finishSyncRun(runId, result);
    return jsonResponse({ result, importedLeadIds: [...importedLeadIds] });
  } catch (error) {
    if (error instanceof CrmWorkspaceAccessError) return jsonResponse({ error: error.message }, error.status);
    result.failed += 1;
    result.errors.push(error instanceof Error ? error.message : 'HubSpot import failed.');
    if (runId) await finishSyncRun(runId, result, 'error');
    return jsonResponse({ error: result.errors[0], result }, 400);
  }
});
