import { assertCrmWorkspaceAccess, CrmWorkspaceAccessError } from "../_shared/crm-workspace-access.ts";
import { getActiveConnection, getAuthenticatedUser, jsonResponse, optionsResponse } from '../_shared/hubspot.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse();

  try {
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const organizationId = body.organizationId;
    if (!organizationId) throw new Error('Missing organizationId');

    const { supabase, authorization } = await getAuthenticatedUser(req);

    await assertCrmWorkspaceAccess(authorization, organizationId);

    const connection = await getActiveConnection(organizationId);

    await supabase.from('crm_connection_tokens').delete().eq('connection_id', connection.id);
    await supabase
      .from('crm_connections')
      .update({ status: 'disconnected', updated_at: new Date().toISOString() })
      .eq('id', connection.id)
      .eq('organization_id', organizationId);

    return jsonResponse({ disconnected: true });
  } catch (error) {
    if (error instanceof CrmWorkspaceAccessError) return jsonResponse({ error: error.message }, error.status);
    return jsonResponse({ error: error instanceof Error ? error.message : 'HubSpot disconnect failed.' }, 400);
  }
});
