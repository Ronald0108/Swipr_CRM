import { convert } from "npm:html-to-text@9.0.5";
import {
  getAuthenticatedUser,
  getUserClient,
  gmailApi,
  jsonResponse,
  optionsResponse,
  refreshGmailAccessToken,
} from "../_shared/gmail.ts";

type MimeBody = { data?: string; attachmentId?: string };
type MimePart = {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: MimeBody;
  parts?: MimePart[];
};
type LinkedMessage = {
  gmail_message_id: string;
  connection_id: string;
  gmail_mailbox_connections: { user_id: string; status: string };
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function partHeader(part: MimePart, name: string) {
  return part.headers?.find((header) => header.name.toLowerCase() === name)?.value;
}

function bodyParts(part: MimePart): MimePart[] {
  if (part.filename || /^attachment\b/i.test(partHeader(part, "content-disposition")?.trim() ?? "")) {
    return [];
  }
  if (part.mimeType?.toLowerCase().startsWith("multipart/")) {
    return (part.parts ?? []).flatMap(bodyParts);
  }
  return part.body?.data || part.body?.attachmentId ? [part] : [];
}

function decodeBody(data: string, part: MimePart) {
  const bytes = Uint8Array.from(atob(data.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
  const charset = partHeader(part, "content-type")?.match(/\bcharset\s*=\s*"?([^";\s]+)/i)?.[1] ?? "utf-8";
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    decoder = new TextDecoder();
  }
  return decoder.decode(bytes);
}

async function readMessageText(accessToken: string, id: string) {
  const messagePath = `messages/${encodeURIComponent(id)}`;
  const { payload } = await gmailApi<{ payload?: MimePart }>(accessToken, `${messagePath}?format=full`);
  const parts = payload ? bodyParts(payload) : [];
  for (const mimeType of ["text/plain", "text/html"]) {
    for (const part of parts.filter((part) => part.mimeType?.toLowerCase() === mimeType)) {
      let data = part.body?.data;
      if (!data && part.body?.attachmentId) {
        const path = `${messagePath}/attachments/${encodeURIComponent(part.body.attachmentId)}`;
        ({ data } = await gmailApi<MimeBody>(accessToken, path));
      }
      if (!data) continue;

      const decoded = decodeBody(data, part);
      const text = mimeType === "text/html"
        ? convert(decoded, {
          wordwrap: false,
          selectors: [
            { selector: "img", format: "skip" },
            { selector: "a", options: { ignoreHref: true } },
          ],
        })
        : decoded;
      if (text.trim()) return text;
    }
  }
  return "";
}

function privateResponse(body: { text: string } | { error: string }, status = 200) {
  const response = jsonResponse(body, status);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "POST") return privateResponse({ error: "Method not allowed." }, 405);

  const input = await req.json().catch(() => null);
  const { organizationId, leadId, messageId } = input ?? {};
  if (![organizationId, leadId, messageId].every((id) => typeof id === "string" && UUID.test(id))) {
    return privateResponse({ error: "A valid workspace, lead, and email are required." }, 400);
  }

  const auth = await getAuthenticatedUser(req).catch(() => null);
  if (!auth) return privateResponse({ error: "Sign in again to read this email." }, 401);

  try {
    const { data: canAccessWorkspace, error: accessError } = await getUserClient(req)
      .rpc("user_has_org_access", { org_id: organizationId });
    if (accessError) throw new Error("Could not check workspace access.");
    if (!canAccessWorkspace) return privateResponse({ error: "You do not have access to this workspace." }, 403);

    const { data: message, error: lookupError } = await auth.supabase
      .from("gmail_messages")
      .select("gmail_message_id, connection_id, gmail_mailbox_connections!inner(user_id, status)")
      .eq("id", messageId)
      .eq("lead_id", leadId)
      .eq("organization_id", organizationId)
      .eq("gmail_mailbox_connections.organization_id", organizationId)
      .maybeSingle<LinkedMessage>();
    if (lookupError) throw new Error("Could not look up this email.");
    if (!message) return privateResponse({ error: "This email is no longer available for this lead." }, 404);
    const mailbox = message.gmail_mailbox_connections;
    if (mailbox.user_id !== auth.user.id) {
      return privateResponse({ error: "Only the user who connected this Gmail mailbox can read its messages." }, 403);
    }
    if (mailbox.status !== "active") {
      return privateResponse({ error: "Reconnect Gmail in Integrations to read this email." }, 409);
    }

    const accessToken = await refreshGmailAccessToken(message.connection_id);
    const text = await readMessageText(accessToken, message.gmail_message_id);
    return privateResponse({ text });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load this email from Gmail.";
    return privateResponse({ error: message }, 502);
  }
});
