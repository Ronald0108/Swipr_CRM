import * as hub from './hubspot.ts';
import * as sf from './salesforce.ts';
import { crmContactToLeadPayload } from './crm-adapter.ts';
import { assertCrmWorkspaceAccess, CrmWorkspaceAccessError } from './crm-workspace-access.ts';
import { crmFieldValue } from './crm-field-value.ts';

type Provider = 'hubspot' | 'salesforce';
type Fields = Record<string, string>;
type Row = Record<string, unknown>;
const placeholders: Fields = { name: 'Lead Name', title: 'Position', company: 'Insert Company' };

export function values(row: Row, keys: string[]) {
  return Object.fromEntries(keys.map((key) => [key, crmFieldValue(row[key], placeholders[key])]));
}
export function diff(local: Fields, base: Fields) {
  return Object.fromEntries(Object.entries(local).filter(([k, v]) => v && v !== base[k]));
}

async function salesforceWrite(token: string, url: string, fields: Fields, id?: string) {
  const props: Fields = {};
  if (fields.name) {
    const name = sf.splitName(fields.name);
    if (name.firstname) props.FirstName = name.firstname;
    props.LastName = name.lastname;
  } else if (!id) throw new Error('Salesforce requires a contact name.');
  for (
    const [field, key] of Object.entries({
      title: 'Title',
      phone: 'Phone',
      email: 'Email',
      notes: 'Description',
    })
  ) {
    if (fields[field]) props[key] = fields[field];
  }
  if (fields.company) {
    const account = await sf.getOrCreateAccount(token, url, fields.company);
    if (!account) throw new Error('Could not resolve Salesforce account.');
    props.AccountId = account;
  }
  const response = await fetch(
    url + '/services/data/v60.0/sobjects/Contact' + (id ? '/' + encodeURIComponent(id) : ''),
    {
      method: id ? 'PATCH' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(props),
    },
  );
  if (!response.ok) throw new Error('Salesforce request failed: ' + response.status + ' Contact');
  return id || (await response.json()).id;
}

export function contacts(provider: Provider, operation: 'import' | 'export') {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return hub.optionsResponse();
    if (req.method !== 'POST') return hub.jsonResponse({ error: 'Use POST.' }, 405);
    const body = await req.json().catch(() => null);
    const org = body?.organizationId;
    const preview = operation === 'export' && body?.preview === true;
    const isHub = provider === 'hubspot';
    const api = isHub ? hub : sf;
    const db = hub.getAdminClient();
    const owner = crypto.randomUUID();
    let locked = false;
    let run = '';
    const result = { created: 0, updated: 0, skipped: 0, failed: 0, errors: [] as string[] };
    try {
      const { user, authorization } = await hub.getAuthenticatedUser(req);
      await assertCrmWorkspaceAccess(authorization, org);
      const conn = await api.getActiveConnection(org);
      const account = String(conn.portal_id ?? '');
      if (!account) throw new Error('Reconnect your CRM to verify the account.');
      const token = isHub ? await hub.refreshHubSpotToken(conn.id) : await sf.refreshSalesforceToken(conn.id);
      if (isHub) {
        const identity = await hub.getHubSpotIdentity(token);
        if (String(identity.hub_id ?? identity.hubId) !== account) throw new Error('Verify HubSpot account.');
      }
      const props = isHub ? await hub.fetchHubSpotContactPropertyNames(token) : new Set<string>();
      const keys = [
        'name',
        'phone',
        'email',
        'title',
        'company',
        ...(isHub ? ['location', 'source', 'notes'].filter((k) => props.has('swipr_' + k)) : ['notes']),
      ];
      if (!preview) {
        await db.from('hubspot_export_locks').delete().eq('organization_id', org).lt(
          'expires_at',
          new Date().toISOString(),
        ).throwOnError();
        const { error } = await db.from('hubspot_export_locks').insert({
          organization_id: org,
          owner,
          expires_at: new Date(Date.now() + 600000).toISOString(),
        });
        if (error) throw new Error('Another CRM operation is in progress.');
        locked = true;
      }
      async function rows(table: string) {
        const all = [];
        for (let start = 0;; start += 500) {
          let query = db.from(table).select('*').eq('organization_id', org);
          if (table === 'crm_contact_links') query = query.eq('provider', provider);
          const { data } = await query.order('id').range(start, start + 499).throwOnError();
          all.push(...data);
          if (data.length < 500) return all;
        }
      }
      const [leads, links] = await Promise.all([rows('leads'), rows('crm_contact_links')]);
      const byLead = new Map(links.map((l) => [l.lead_id, l]));
      const byRemote = new Map(links.map((l) => [l.external_contact_id, l]));
      const remote = new Map<string, Row>();
      if (operation === 'import' || links.some((l) => !l.contact_snapshot)) {
        if (isHub) {
          for (const c of await hub.fetchAllHubSpotContacts(token, props)) {
            remote.set(c.id, hub.hubspotContactToLeadPayload(c, org, user.id));
          }
        } else {
          for (const c of await sf.fetchSalesforceContacts(token, conn.instance_url)) {
            remote.set(c.externalId, crmContactToLeadPayload(c, org, user.id, provider));
          }
        }
      }
      const warnings: string[] = [];
      const pending = [];
      for (const lead of leads) {
        const link = byLead.get(lead.id);
        if (!link && (lead.crm_external_id || ['hubspot', 'salesforce'].includes(lead.crm_source))) continue;
        const local = values(lead, keys);
        const id = link?.external_contact_id;
        let base = link?.contact_snapshot;
        if (
          link &&
          ((link.snapshot_account || link.hubspot_portal_id || account) !== account ||
            (!base && !remote.has(id)))
        ) {
          warnings.push(lead.name + ' · Verify the linked account and contact.');
          continue;
        }
        if (link && !base) {
          const previous = values(remote.get(id)!, keys);
          const mismatches = keys.filter((k) => previous[k] !== local[k]);
          if (mismatches.some((k) => !isHub || !lead.hubspot_pending?.[k])) {
            warnings.push(
              lead.name + ' · Review differences in ' + mismatches.join(', ') + ' before syncing.',
            );
            continue;
          }
          base = previous;
          await db.from('crm_contact_links').update({
            contact_snapshot: base,
            snapshot_account: account,
            ...(isHub ? { hubspot_portal_id: account } : {}),
          })
            .eq('id', link.id).is('contact_snapshot', null).throwOnError();
          link.contact_snapshot = base;
        }
        const changes = diff(local, base ?? {});
        if (!id && !['name', 'company', 'phone', 'email', 'title'].some((k) => changes[k])) continue;
        if (Object.keys(changes).length) pending.push({ leadId: lead.id, id, changes, base });
      }
      const summary = {
        created: pending.filter((p) => !p.id).length,
        modified: pending.filter((p) => p.id).length,
      };
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(
          JSON.stringify([
            org,
            provider,
            account,
            pending.map(({ leadId, id, changes }) => [leadId, id, changes]),
          ]),
        ),
      );
      const revision = btoa(String.fromCharCode(...new Uint8Array(digest)));
      if (preview) {
        return hub.jsonResponse({ revision, account: conn.account_name ?? account, summary, warnings });
      }
      if (operation === 'export' && body.revision !== revision) {
        return hub.jsonResponse({ error: 'Pending changes changed. Review again.' }, 409);
      }
      run = (await api.createSyncRun(user.id, org, conn.id, operation)).id;
      const importedLeadIds = [];
      const saveLink = async (lead_id: string, external_contact_id: string, contact_snapshot: Fields) => {
        await db.from('crm_contact_links').upsert({
          lead_id,
          external_contact_id,
          contact_snapshot,
          provider,
          user_id: user.id,
          organization_id: org,
          snapshot_account: account,
          last_synced_at: new Date().toISOString(),
          ...(isHub ? { hubspot_portal_id: account } : {}),
        }, { onConflict: 'organization_id,provider,lead_id' }).throwOnError();
      };
      if (operation === 'import') {
        for (const [id, payload] of remote) {
          try {
            const link = byRemote.get(id);
            if (
              link && (!link.contact_snapshot || (link.snapshot_account && link.snapshot_account !== account))
            ) {
              result.skipped++;
              continue;
            }
            const lead = link
              ? leads.find((l) => l.id === link.lead_id)
              : leads.find((l) => payload.email && l.email === payload.email);
            const next = values(payload, keys);
            let leadId = lead?.id;
            if (lead) {
              if (!link) {
                warnings.push(lead.name + ' · Review matching email before linking.');
                result.skipped++;
                continue;
              }
              const local = values(lead, keys);
              const patch: Fields = {};
              for (const key of keys) {
                if (local[key] !== link.contact_snapshot[key]) next[key] = link.contact_snapshot[key];
                else if (local[key] !== next[key]) patch[key] = next[key];
              }
              if (Object.keys(patch).length) {
                await db.from('leads').update(patch).eq('id', lead.id).eq('organization_id', org).eq(
                  'local_updated_at',
                  lead.local_updated_at,
                ).select('id').single().throwOnError();
                result.updated++;
              } else result.skipped++;
            } else {
              const { data } = await db.from('leads').insert(payload).select('id').single().throwOnError();
              leadId = data.id;
              result.created++;
            }
            await saveLink(leadId, id, next);
            importedLeadIds.push(leadId);
          } catch (err) {
            result.failed++;
            result.errors.push(String(err));
          }
        }
      } else {for (const item of pending) {
          const { leadId, id, changes, base } = item;
          const key = { organization_id: org, provider, account, lead_id: leadId };
          try {
            let contactId = id;
            if (!id) {
              const { data } = await db.from('contact_creations').select('*').match(key).maybeSingle()
                .throwOnError();
              if (data && !data.remote_id) {
                throw new Error('Unconfirmed creation. Verify the CRM contact before retrying.');
              }
              if (data) contactId = data.remote_id;
              else await db.from('contact_creations').insert(key).throwOnError();
            }
            const creating = !contactId;
            try {
              if (isHub) {
                const response = await hub.hubspotRequest(
                  token,
                  '/crm/v3/objects/contacts' + (contactId ? '/' + encodeURIComponent(contactId) : ''),
                  {
                    method: creating ? 'POST' : 'PATCH',
                    body: JSON.stringify({ properties: hub.leadToHubSpotProperties(changes, props) }),
                  },
                );
                contactId = contactId || response.id;
              } else contactId = await salesforceWrite(token, conn.instance_url, changes, contactId);
              if (!contactId) throw new Error('Unconfirmed contact creation.');
            } catch (err) {
              if (
                creating &&
                /request failed: (400|401|403|404|409|422|429) |requires a contact name|resolve Salesforce account/
                  .test(String(err))
              ) {
                await db.from('contact_creations').delete().match(key).throwOnError();
              }
              throw err;
            }
            if (!id) {
              await db.from('contact_creations').update({ remote_id: contactId }).match(key).throwOnError();
            }
            await saveLink(leadId, contactId, { ...base, ...changes });
            if (id) result.updated++;
            else result.created++;
          } catch (err) {
            result.failed++;
            result.errors.push(String(err));
          }
        }}
      result.errors.push(...warnings);
      result.skipped += warnings.length;
      await api.updateConnectionSyncTime(conn.id);
      await api.finishSyncRun(run, result, result.failed ? 'error' : 'success');
      return hub.jsonResponse({ result, importedLeadIds });
    } catch (err) {
      result.failed++;
      result.errors.push(String(err));
      if (run) await api.finishSyncRun(run, result, 'error');
      return hub.jsonResponse(
        { error: String(err), result },
        err instanceof CrmWorkspaceAccessError ? err.status : 400,
      );
    } finally {
      if (locked) await db.from('hubspot_export_locks').delete().eq('owner', owner);
    }
  };
}
