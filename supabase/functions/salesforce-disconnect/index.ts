import { assertCrmWorkspaceAccess, CrmWorkspaceAccessError } from "../_shared/crm-workspace-access.ts";
import { getActiveConnection, getAuthenticatedUser, jsonResponse, optionsResponse } from '../_shared/salesforce.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse();

  try {
    const { supabase, authorization } = await getAuthenticatedUser(req);
    const { organizationId } = await req.json().catch(() => ({}));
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
    return jsonResponse({ error: error instanceof Error ? error.message : 'Salesforce disconnect failed.' }, 400);
  }
});
