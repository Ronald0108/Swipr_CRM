import { getAdminClient, hubspotRequest, jsonResponse } from './hubspot.ts';

export const outcomes = new Map([
  ["connected", "Connected"],
  ["voicemail", "Voicemail"],
  ["no_answer", "Unanswered"],
  ["busy", "Busy"],
  ["wrong_number", "Wrong number"],
  ["declined", "Declined"],
]);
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

export interface ExportActivity {
  id: string;
  created_at: string;
  activity_type: string;
  metadata: { status?: string; notes?: string } | null;
}

export async function sendActivity(
  supabase: ReturnType<typeof getAdminClient>, token: string, portalId: string,
  contactId: string, activity: ExportActivity,
) {
    const activityId = activity.id;
    const call = activity.activity_type === 'call';
    const outcome = outcomes.get(activity.metadata?.status ?? '');
    if (call && !outcome) throw new Error('Invalid call outcome.');
    const ledger = supabase.from("hubspot_call_note_exports");
    const { data: existing, error: lookupError } = await ledger
      .select("portal_id, contact_id, note_id").eq("activity_id", activityId).maybeSingle();
    if (lookupError) throw lookupError;
    if (existing && (existing.portal_id !== portalId || existing.contact_id !== contactId)) {
      return jsonResponse({ error: "The linked HubSpot contact changed after this call was submitted." }, 409);
    }
    if (existing?.note_id) return jsonResponse({ status: "already_synced" });

    const reference = call ? `Swipr call reference: ${activityId}` : `Swipr activity reference: ${activityId}`;
    let noteId: string;
    if (existing) {
      const recovered = await findExistingNote(token, contactId, reference);
      if (!recovered) {
        return jsonResponse({ error: "The previous update is still unconfirmed. Check HubSpot or retry to check again." }, 409);
      }
      noteId = recovered;
    } else {
      const { error: claimError } = await ledger.insert({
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
              hs_note_body: call
                ? `Swipr call outcome: ${outcome}<br>${escaped ? `Call notes: ${escaped}<br>` : ""}${reference}`
                : `Swipr activity: ${activity.activity_type.replace(/[^a-z_]/gi, '')}<br>${escaped ? escaped + '<br>' : ''}${reference}`,
            },
            associations: [{ to: { id: contactId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }] }],
          }),
        });
        if (!note?.id) throw new Error("HubSpot did not return a note ID.");
        noteId = String(note.id);
      } catch (error) {
        // Release only on explicit rejection. An ambiguous response must be reconciled before another POST.
        if (error instanceof Error && /^HubSpot request failed: (400|401|403|404|422|429) /.test(error.message)) {
          const { error: releaseError } = await ledger.delete().eq("activity_id", activityId);
          if (releaseError) throw releaseError;
          return jsonResponse({ error: "HubSpot rejected the call note. Check the contact and HubSpot connection before retrying." }, 502);
        }
        console.error("HubSpot call note submission was not confirmed", activityId);
        return jsonResponse({ error: "HubSpot did not confirm the update. Retry to check for the note before sending again." }, 502);
      }
    }

    const { error: saveError } = await ledger.update({ note_id: noteId }).eq("activity_id", activityId);
    if (saveError) throw saveError;
    return jsonResponse({ status: existing ? "already_synced" : "synced" });
}
