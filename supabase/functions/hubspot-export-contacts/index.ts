import { assertCrmWorkspaceAccess, CrmWorkspaceAccessError } from '../_shared/crm-workspace-access.ts';
import {
  createSyncRun, fetchHubSpotContactPropertyNames, finishSyncRun, getActiveConnection,
  getAuthenticatedUser, getHubSpotIdentity, hubspotRequest, jsonResponse, leadToHubSpotProperties,
  optionsResponse, refreshHubSpotToken, updateConnectionSyncTime,
} from '../_shared/hubspot.ts';
import { type ExportActivity, sendActivity } from '../_shared/hubspot-activity.ts';

type Pending = {
  lead: Record<string, unknown> & { id: string; hubspot_pending: Record<string, string> };
  link: { external_contact_id: string; hubspot_portal_id: string } | null;
  activities: ExportActivity[];
};

function prepare(rows: Pending[], properties: Set<string>) {
  return rows.flatMap(({ lead, link, activities }) => {
    const versions = lead.hubspot_pending;
    const fields = link ? Object.fromEntries(Object.keys(versions).map(key => [key, lead[key]])) : lead;
    const changes = leadToHubSpotProperties(fields, properties);
    if (!Object.keys(changes).length && !activities.length) return [];
    const missingLink = !link && !!lead.crm_external_id;
    return [{ id: lead.id, link, missingLink, versions, changes, activities }];
  });
}

function counts(items: ReturnType<typeof prepare>) {
  const summary = { modified: 0, created: 0, calls: 0, other: 0 };
  for (const item of items) {
    if (!item.link) summary.created++;
    else if (Object.keys(item.changes).length) summary.modified++;
    for (const activity of item.activities) summary[activity.activity_type === 'call' ? 'calls' : 'other']++;
  }
  return summary;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return optionsResponse();
  if (req.method !== 'POST') return jsonResponse({ error: 'Use POST.' }, 405);
  const body = await req.json().catch(() => null);
  const { organizationId, revision, preview, includeHistory = false } = body ?? {};
  if (!preview && !revision) return jsonResponse({ error: 'Review the pending changes first.' }, 409);
  const auth = await getAuthenticatedUser(req).catch(() => null);
  if (!auth) return jsonResponse({ error: 'Sign in again.' }, 401);
  const { user, authorization, supabase } = auth;
  const owner = crypto.randomUUID();
  let locked = false;
  let runId: string | null = null;
  const result = { created: 0, updated: 0, skipped: 0, failed: 0, sent: 0, remaining: 0, errors: [] as string[] };
  try {
    await assertCrmWorkspaceAccess(authorization, organizationId);
    const connection = await getActiveConnection(organizationId);
    const token = await refreshHubSpotToken(connection.id);
    const portalId = String(connection.portal_id ?? '');
    const identity = await getHubSpotIdentity(token);
    if (!portalId || String(identity.hub_id ?? identity.hubId) !== portalId) throw new Error('Verify your HubSpot connection.');
    const properties = await fetchHubSpotContactPropertyNames(token);
    const pending = async () => {
      const { data, error } = await supabase.rpc('hubspot_pending_items', {
        workspace: organizationId, include_history: includeHistory === true,
      });
      if (error) throw error;
      return prepare(data, properties);
    };
    if (!preview) {
      await supabase.from('hubspot_export_locks').delete().eq('organization_id', organizationId)
        .lt('expires_at', new Date().toISOString()).throwOnError();
      const { error } = await supabase.from('hubspot_export_locks').insert({
        organization_id: organizationId, owner, expires_at: new Date(Date.now() + 600000).toISOString(),
      });
      if (error) throw new Error('An export is already running. Review again shortly.');
      locked = true;
    }
    const items = await pending();
    const bytes = new TextEncoder().encode(JSON.stringify([organizationId, portalId, includeHistory, items]));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const fingerprint = btoa(String.fromCharCode(...new Uint8Array(digest)));
    if (preview) return jsonResponse({ summary: counts(items), revision: fingerprint, account: connection.account_name ?? portalId });
    if (revision !== fingerprint) return jsonResponse({ error: 'The pending changes have changed. Review again.' }, 409);

    runId = String((await createSyncRun(user.id, organizationId, connection.id, 'export')).id);
    for (const { id, link, missingLink, versions, changes, activities } of items) {
      try {
        if (missingLink) throw new Error('Import from HubSpot to verify this existing contact.');
        let contactId = link?.external_contact_id;
        if (link && (link.hubspot_portal_id !== portalId || !contactId || !/^\d+$/.test(contactId))) {
          throw new Error('Import from the connected HubSpot account to verify this link.');
        }
        if (!contactId) {
          if (!Object.keys(changes).length) throw new Error('Add contact details before exporting.');
          const creations = supabase.from('hubspot_contact_creations');
          const { data: previous } = await creations.select('*').eq('lead_id', id).maybeSingle().throwOnError();
          if (previous && (previous.portal_id !== portalId || !previous.contact_id)) {
            throw new Error('Unconfirmed creation. Verify the contact in HubSpot before retrying.');
          }
          if (previous) {
            contactId = previous.contact_id;
            await hubspotRequest(token, '/crm/v3/objects/contacts/' + contactId, {
              method: 'PATCH', body: JSON.stringify({ properties: changes }),
            });
          } else {
            await creations.insert({ lead_id: id, portal_id: portalId }).throwOnError();
            try {
              const created = await hubspotRequest(token, '/crm/v3/objects/contacts', {
                method: 'POST', body: JSON.stringify({ properties: changes }),
              });
              if (!created.id) throw new Error('Unconfirmed contact creation.');
              contactId = String(created.id);
            } catch (error) {
              if (error instanceof Error && /^HubSpot request failed: (400|401|403|404|409|422|429) /.test(error.message)) {
                await creations.delete().eq('lead_id', id).throwOnError();
              }
              throw error;
            }
            await creations.update({ contact_id: contactId }).eq('lead_id', id).throwOnError();
          }
          await supabase.from('crm_contact_links').insert({
            user_id: user.id, organization_id: organizationId, provider: 'hubspot', lead_id: id,
            external_contact_id: contactId, hubspot_portal_id: portalId, last_synced_at: new Date().toISOString(),
          }).throwOnError();
          result.created++;
        } else if (Object.keys(changes).length) {
          await hubspotRequest(token, '/crm/v3/objects/contacts/' + contactId, {
            method: 'PATCH', body: JSON.stringify({ properties: changes }),
          });
          result.updated++;
        }
        if (!contactId) throw new Error('Missing contact ID.');
        if (Object.keys(changes).length) {
          await supabase.rpc('ack_hubspot_fields', { workspace: organizationId, contact: id, versions }).throwOnError();
        }
        for (const activity of activities) {
          try {
            const response = await sendActivity(supabase, token, portalId, contactId, activity);
            const report = await response.json();
            if (!response.ok) throw new Error(report.error);
            if (report.status === 'synced') result.sent++;
            else result.skipped++;
          } catch (error) {
            result.failed++;
            result.errors.push(error instanceof Error ? error.message : 'Activity pending.');
          }
        }
      } catch (error) {
        result.failed++;
        result.errors.push(error instanceof Error ? error.message : 'Contact pending.');
      }
    }
    result.remaining = Object.values(counts(await pending())).reduce((sum, n) => sum + n, 0);
    await updateConnectionSyncTime(connection.id);
    await finishSyncRun(runId, result, result.failed ? 'error' : 'success');
    return jsonResponse({ result });
  } catch (error) {
    if (error instanceof CrmWorkspaceAccessError) return jsonResponse({ error: error.message }, error.status);
    result.failed++;
    result.errors.push(error instanceof Error ? error.message : 'Export failed.');
    if (runId) await finishSyncRun(runId, result, 'error');
    return jsonResponse({ error: result.errors[0], result }, 400);
  } finally {
    if (locked) await supabase.from('hubspot_export_locks').delete().eq('owner', owner);
  }
});
