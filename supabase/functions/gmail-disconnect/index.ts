import { assertOrganizationMember, getAuthenticatedUser, jsonResponse, optionsResponse } from "../_shared/gmail.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  try {
    const { supabase, user } = await getAuthenticatedUser(req);
    const { organizationId } = await req.json();
    if (typeof organizationId !== "string") throw new Error("Workspace is required.");
    await assertOrganizationMember(supabase, user.id, organizationId);
    const { data: connection, error: findError } = await supabase
      .from("gmail_mailbox_connections")
      .select("id")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (findError) throw findError;
    if (connection) {
      const { error: tokenError } = await supabase.from("gmail_mailbox_tokens").delete().eq("connection_id", connection.id);
      if (tokenError) throw tokenError;
      const { error } = await supabase.from("gmail_mailbox_connections").update({
        status: "disconnected",
        updated_at: new Date().toISOString(),
      }).eq("id", connection.id);
      if (error) throw error;
    }
    return jsonResponse({ disconnected: true });
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Could not disconnect Gmail." }, 400);
  }
});
