import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.99.2";

export class CrmWorkspaceAccessError extends Error {
  constructor(message: string, readonly status: 400 | 403 | 500) {
    super(message);
  }
}

export async function assertCrmWorkspaceAccess(authorization: string, organizationId: unknown) {
  if (typeof organizationId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(organizationId)) {
    throw new CrmWorkspaceAccessError("A valid workspace ID is required.", 400);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anonKey) throw new CrmWorkspaceAccessError("Could not verify workspace access.", 500);

  const client = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
  const { data, error } = await client.rpc("user_has_org_access", { org_id: organizationId });
  assertAccessResult(data, error);
}

export async function assertCrmOAuthWorkspaceAccess(client: SupabaseClient, organizationId: string, userId: string) {
  const { data, error } = await client.rpc("user_has_org_access_for_oauth", {
    org_id: organizationId,
    user_id: userId,
  });
  assertAccessResult(data, error);
}

function assertAccessResult(allowed: unknown, error: unknown) {
  if (error) {
    console.error("Could not verify CRM workspace access", error);
    throw new CrmWorkspaceAccessError("Could not verify workspace access.", 500);
  }
  if (allowed !== true) throw new CrmWorkspaceAccessError("You do not have access to this workspace.", 403);
}
