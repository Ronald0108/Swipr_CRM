import { outcomes, sendActivity } from '../_shared/hubspot-activity.ts';
import { assertCrmWorkspaceAccess, CrmWorkspaceAccessError } from "../_shared/crm-workspace-access.ts";
import {
  getActiveConnection,
  getAuthenticatedUser,
  getHubSpotIdentity,
  jsonResponse,
  optionsResponse,
  refreshHubSpotToken,
} from "../_shared/hubspot.ts";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "POST") return jsonResponse({ error: "Use POST." }, 405);

  const input = await req.json().catch(() => null);
  const { organizationId, leadId, activityId } = input ?? {};
  if (typeof activityId !== "string" || !uuid.test(activityId) || typeof leadId !== "string" || !leadId) {
    return jsonResponse({ error: "A lead and saved call outcome are required." }, 400);
  }

  const auth = await getAuthenticatedUser(req).catch(() => null);
  if (!auth) return jsonResponse({ error: "Sign in again to update HubSpot." }, 401);
  const { supabase, authorization } = auth;
  try {
    await assertCrmWorkspaceAccess(authorization, organizationId);
    const { data: activity, error: activityError } = await supabase
      .from("lead_activities").select("id, activity_type, created_at, metadata")
      .eq("id", activityId).eq("lead_id", leadId).eq("organization_id", organizationId)
      .eq("activity_type", "call").maybeSingle();
    if (activityError) throw activityError;
    const outcome = outcomes.get(activity?.metadata?.status);
    if (!activity || !outcome) return jsonResponse({ error: "This saved call outcome was not found." }, 404);

    const { data: link, error: linkError } = await supabase
      .from("crm_contact_links").select("external_contact_id, hubspot_portal_id")
      .eq("lead_id", leadId).eq("organization_id", organizationId)
      .eq("provider", "hubspot").maybeSingle();
    if (linkError) throw linkError;
    const contactId = link?.external_contact_id;
    if (!contactId || !/^\d+$/.test(contactId)) {
      return jsonResponse({ error: "This lead is not linked to a HubSpot contact." }, 409);
    }

    const connection = await getActiveConnection(organizationId);
    const portalId = String(connection.portal_id ?? "");
    if (!portalId) return jsonResponse({ error: "Reconnect HubSpot in Integrations." }, 409);
    if (link.hubspot_portal_id !== portalId) {
      return jsonResponse({ error: "Import from the linked HubSpot account to verify this contact before updating it." }, 409);
    }
    const token = await refreshHubSpotToken(connection.id);
    const identity = await getHubSpotIdentity(token);
    if (String(identity.hub_id ?? identity.hubId ?? "") !== portalId) {
      return jsonResponse({ error: "The HubSpot account changed. Reconnect the original account to continue." }, 409);
    }
    return await sendActivity(supabase, token, portalId, contactId, activity);
  } catch (error) {
    if (error instanceof CrmWorkspaceAccessError) return jsonResponse({ error: error.message }, error.status);
    console.error("Could not confirm HubSpot call note", activityId, error);
    return jsonResponse({ error: error instanceof Error && error.message === "HubSpot is not connected."
      ? error.message : "Could not confirm the HubSpot update. Try again." }, 502);
  }
});
