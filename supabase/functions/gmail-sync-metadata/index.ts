import {
  assertOrganizationMember,
  getAuthenticatedUser,
  getAdminClient,
  gmailApi,
  jsonResponse,
  optionsResponse,
  refreshGmailAccessToken,
} from "../_shared/gmail.ts";

type MessageList = { messages?: Array<{ id: string }>; nextPageToken?: string };
type MessageMetadata = {
  id: string;
  threadId: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: { headers?: Array<{ name: string; value: string }> };
};

function header(message: MessageMetadata, name: string) {
  return message.payload?.headers?.find((item) => item.name.toLowerCase() === name.toLowerCase())?.value ?? "";
}

function addresses(value: string) {
  return [...value.matchAll(/(?:^|,\s*)(?:[^<,]*<)?([^>,\s]+@[^>,\s]+)>?/g)]
    .map((match) => match[1].trim().toLowerCase());
}

async function fetchMetadataBatch(accessToken: string, ids: string[]) {
  return await Promise.all(ids.map((id) => gmailApi<MessageMetadata>(
    accessToken,
    `messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`,
  )));
}

const BACKFILL_BATCH_SIZE = 25;
const LEAD_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  let connectionId: string | undefined;
  try {
    const { supabase, user } = await getAuthenticatedUser(req);
    const { organizationId, leadIds } = await req.json();
    if (!organizationId) throw new Error("Workspace is required.");
    const backfill = leadIds !== undefined;
    if (backfill && (
      !Array.isArray(leadIds) || !leadIds.length || leadIds.length > BACKFILL_BATCH_SIZE
      || leadIds.some((id) => typeof id !== "string" || !LEAD_ID_PATTERN.test(id))
    )) {
      throw new Error("Provide between 1 and 25 valid lead IDs.");
    }
    await assertOrganizationMember(supabase, user.id, organizationId);

    const { data: connection, error: connectionError } = await supabase
      .from("gmail_mailbox_connections")
      .select("id, email_address, status, last_synced_at")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (connectionError) throw connectionError;
    if (!connection || connection.status === "disconnected") {
      if (backfill) return jsonResponse({ matched: 0, scanned: 0, mailboxConnected: false });
      throw new Error("Connect a Gmail mailbox before syncing.");
    }
    if (connection.status === "error") throw new Error("Reconnect the Gmail mailbox before syncing.");
    connectionId = connection.id;

    const leadsQuery = supabase
      .from("leads")
      .select("id, email")
      .eq("organization_id", organizationId)
      .neq("email", "");
    if (backfill) leadsQuery.in("id", leadIds);
    const { data: leads, error: leadsError } = await leadsQuery;
    if (leadsError) throw leadsError;

    const leadIdsByEmail = new Map<string, string[]>();
    for (const lead of leads ?? []) {
      const email = String(lead.email ?? "").trim().toLowerCase();
      if (!/^[^\s"{}]+@[^\s"{}]+$/.test(email)) continue;
      const ids = leadIdsByEmail.get(email) ?? [];
      ids.push(lead.id);
      leadIdsByEmail.set(email, ids);
    }

    const syncStartedAt = new Date().toISOString();
    let matched = 0;
    let scanned = 0;
    if (leadIdsByEmail.size) {
      const accessToken = await refreshGmailAccessToken(connection.id);
      const lastSynced = connection.last_synced_at ? new Date(connection.last_synced_at).getTime() : null;
      const dateFilter = !backfill && lastSynced
        ? `after:${Math.floor((lastSynced - 5 * 60_000) / 1000)}`
        : "newer_than:30d";
      let query = `${dateFilter} (in:inbox OR in:sent)`;
      if (backfill) {
        const participants = [...leadIdsByEmail.keys()].flatMap((email) =>
          ["from", "to", "cc"].map((field) => `${field}:${JSON.stringify(email)}`)
        );
        query = `${dateFilter} -in:drafts {${participants.join(" ")}}`;
      }
      const mailboxEmail = connection.email_address.toLowerCase();
      let pageToken: string | undefined;
      do {
        const params = new URLSearchParams({ maxResults: "100", q: query });
        if (pageToken) params.set("pageToken", pageToken);
        const page = await gmailApi<MessageList>(accessToken, `messages?${params}`);
        const ids = (page.messages ?? []).map((message) => message.id);
        pageToken = page.nextPageToken;

        const messages: MessageMetadata[] = [];
        for (let index = 0; index < ids.length; index += 10) {
          messages.push(...await fetchMetadataBatch(accessToken, ids.slice(index, index + 10)));
        }
        scanned += messages.length;

        const rows = messages.flatMap((message) => {
          const fromAddress = addresses(header(message, "From"))[0] ?? "";
          const toAddresses = [
            ...addresses(header(message, "To")),
            ...addresses(header(message, "Cc")),
          ];
          const matchingLeadIds = new Set(
            [fromAddress, ...toAddresses]
              .filter((email) => email !== mailboxEmail)
              .flatMap((email) => leadIdsByEmail.get(email) ?? []),
          );
          const sent = message.labelIds?.includes("SENT") || fromAddress === mailboxEmail;
          return [...matchingLeadIds].map((leadId) => ({
            organization_id: organizationId,
            connection_id: connection.id,
            lead_id: leadId,
            gmail_message_id: message.id,
            thread_id: message.threadId,
            direction: sent ? "sent" : "received",
            from_address: fromAddress,
            to_addresses: toAddresses,
            subject: header(message, "Subject"),
            sent_at: message.internalDate ? new Date(Number(message.internalDate)).toISOString() : syncStartedAt,
          }));
        });
        if (rows.length) {
          const { count, error } = await supabase
            .from("gmail_messages")
            .upsert(rows, {
              onConflict: "connection_id,gmail_message_id,lead_id",
              ignoreDuplicates: true,
              count: "exact",
            });
          if (error) throw error;
          matched += count ?? 0;
        }
      } while (pageToken && (backfill || scanned < 2000));
    }

    if (!backfill) {
      const { error } = await supabase.from("gmail_mailbox_connections").update({
        last_synced_at: syncStartedAt,
        last_sync_count: matched,
        last_sync_error: null,
        updated_at: syncStartedAt,
      }).eq("id", connection.id).eq("status", "active")
        .or(`last_synced_at.is.null,last_synced_at.lt.${syncStartedAt}`);
      if (error) throw error;
    }

    return jsonResponse({ matched, scanned, syncedAt: syncStartedAt, mailboxConnected: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gmail sync failed.";
    if (connectionId) {
      const { error: statusError } = await getAdminClient().from("gmail_mailbox_connections").update({
        status: message.includes("Reconnect") ? "error" : "active",
        last_sync_error: message,
        updated_at: new Date().toISOString(),
      }).eq("id", connectionId).eq("status", "active");
      if (statusError) console.error("Failed to record Gmail sync error:", statusError.message);
    }
    return jsonResponse({ error: message }, 400);
  }
});
