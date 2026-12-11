import { assertCrmWorkspaceAccess, CrmWorkspaceAccessError } from "../_shared/crm-workspace-access.ts";
import {
  getActiveConnection,
  getAuthenticatedUser,
  getHubSpotIdentity,
  hubspotRequest,
  jsonResponse,
  optionsResponse,
  refreshHubSpotToken,
} from "../_shared/hubspot.ts";

const outcomes = new Map([
  ["connected", "Connected"],
  ["voicemail", "Voicemail"],
  ["no_answer", "Unanswered"],
  ["busy", "Busy"],
  ["wrong_number", "Wrong number"],
  ["declined", "Declined"],
]);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function findExistingNote(token: string, contactId: string, reference: string) {
  let after: string | undefined;
  do {
    const query = new URLSearchParams({ limit: "100" });
    if (after) query.set("after", after);
    const page = await hubspotRequest(token, `/crm/v4/objects/contacts/${contactId}/associations/notes?${query}`);
    if (page.results.length) {
      const notes = await hubspotRequest(token, "/crm/v3/objects/notes/batch/read", {
        method: "POST",
        body: JSON.stringify({
          properties: ["hs_note_body"],
          inputs: page.results.map((row: { toObjectId: number }) => ({ id: String(row.toObjectId) })),
        }),
      });
      const match = notes.results.find((note: { properties: { hs_note_body?: string } }) =>
        note.properties.hs_note_body?.includes(reference)
      );
      if (match) return String(match.id);
    }
    after = page.paging?.next?.after;
  } while (after);
  return null;
}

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
      .from("lead_activities").select("created_at, metadata")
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
    const exports = supabase.from("hubspot_call_note_exports");
    const { data: existing, error: lookupError } = await exports
      .select("portal_id, contact_id, note_id").eq("activity_id", activityId).maybeSingle();
    if (lookupError) throw lookupError;
    if (existing && (existing.portal_id !== portalId || existing.contact_id !== contactId)) {
      return jsonResponse({ error: "The linked HubSpot contact changed after this call was submitted." }, 409);
    }
    if (existing?.note_id) return jsonResponse({ status: "already_synced" });

    const token = await refreshHubSpotToken(connection.id);
    const identity = await getHubSpotIdentity(token);
    if (String(identity.hub_id ?? identity.hubId ?? "") !== portalId) {
      return jsonResponse({ error: "The HubSpot account changed. Reconnect the original account to continue." }, 409);
    }
    const reference = `Swipr call reference: ${activityId}`;
    let noteId: string;
    if (existing) {
      const recovered = await findExistingNote(token, contactId, reference);
      if (!recovered) {
        return jsonResponse({ error: "The previous update is still unconfirmed. Check HubSpot or retry to check again." }, 409);
      }
      noteId = recovered;
    } else {
      const { error: claimError } = await exports.insert({
        activity_id: activityId,
        portal_id: portalId,
        contact_id: contactId,
      });
      if (claimError?.code === "23505") {
        return jsonResponse({ error: "This call is already being submitted. Check again shortly." }, 409);
      }
      if (claimError) throw claimError;

      const notes = typeof activity.metadata?.notes === "string" ? activity.metadata.notes : "";
      const escaped = notes.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
        .replace(/\r\n?|\n/g, "<br>");
      try {
        const note = await hubspotRequest(token, "/crm/v3/objects/notes", {
          method: "POST",
          body: JSON.stringify({
            properties: {
              hs_timestamp: activity.created_at,
              hs_note_body: `Swipr call outcome: ${outcome}<br>${escaped ? `Call notes: ${escaped}<br>` : ""}${reference}`,
            },
            associations: [{ to: { id: contactId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }] }],
          }),
        });
        if (!note?.id) throw new Error("HubSpot did not return a note ID.");
        noteId = String(note.id);
      } catch (error) {
        // Release only on explicit rejection. An ambiguous response must be reconciled before another POST.
        if (error instanceof Error && /^HubSpot request failed: (400|401|403|404|422|429) /.test(error.message)) {
          const { error: releaseError } = await exports.delete().eq("activity_id", activityId);
          if (releaseError) throw releaseError;
          return jsonResponse({ error: "HubSpot rejected the call note. Check the contact and HubSpot connection before retrying." }, 502);
        }
        console.error("HubSpot call note submission was not confirmed", activityId);
        return jsonResponse({ error: "HubSpot did not confirm the update. Retry to check for the note before sending again." }, 502);
      }
    }

    const { error: saveError } = await exports.update({ note_id: noteId }).eq("activity_id", activityId);
    if (saveError) throw saveError;
    return jsonResponse({ status: existing ? "already_synced" : "synced" });
  } catch (error) {
    if (error instanceof CrmWorkspaceAccessError) return jsonResponse({ error: error.message }, error.status);
    console.error("Could not confirm HubSpot call note", activityId, error);
    return jsonResponse({ error: error instanceof Error && error.message === "HubSpot is not connected."
      ? error.message : "Could not confirm the HubSpot update. Try again." }, 502);
  }
});
