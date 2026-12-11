import { createClient } from "https://esm.sh/@supabase/supabase-js@2.99.2";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function optionsResponse() {
  return new Response("ok", { headers: corsHeaders });
}

export function requireEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing ${name}.`);
  return value;
}

export function getAdminClient() {
  return createClient(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
  );
}

export function getUserClient(req: Request) {
  return createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
}

export async function getAuthenticatedUser(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Missing authorization token.");
  const supabase = getAdminClient();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) throw new Error("Invalid authorization token.");
  return { supabase, user: data.user };
}

export async function assertOrganizationMember(
  supabase: ReturnType<typeof getAdminClient>,
  userId: string,
  organizationId: string,
) {
  const { data, error } = await supabase
    .from("organization_members")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) throw new Error("You do not have access to this workspace.");
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function encryptionKey() {
  const secret = Deno.env.get("GMAIL_TOKEN_ENCRYPTION_KEY") || requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptToken(token: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await encryptionKey(),
    new TextEncoder().encode(token),
  );
  return { ciphertext: bytesToBase64(new Uint8Array(encrypted)), iv: bytesToBase64(iv) };
}

export async function decryptToken(ciphertext: string, iv: string) {
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(iv) },
    await encryptionKey(),
    base64ToBytes(ciphertext),
  );
  return new TextDecoder().decode(plain);
}

export async function exchangeGoogleCode(code: string, redirectUri: string) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: requireEnv("GMAIL_CLIENT_ID"),
      client_secret: requireEnv("GMAIL_CLIENT_SECRET"),
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!response.ok) throw new Error(`Google token exchange failed (${response.status}).`);
  return await response.json();
}

export async function refreshGmailAccessToken(connectionId: string) {
  const supabase = getAdminClient();
  const { data: tokens, error } = await supabase
    .from("gmail_mailbox_tokens")
    .select("*")
    .eq("connection_id", connectionId)
    .single();
  if (error || !tokens) throw new Error("Gmail authorization is missing. Reconnect the mailbox.");

  if (new Date(tokens.expires_at).getTime() > Date.now() + 60_000) {
    return await decryptToken(tokens.access_token_ciphertext, tokens.access_token_iv);
  }

  const refreshToken = await decryptToken(tokens.refresh_token_ciphertext, tokens.refresh_token_iv);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: requireEnv("GMAIL_CLIENT_ID"),
      client_secret: requireEnv("GMAIL_CLIENT_SECRET"),
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!response.ok) throw new Error("Gmail authorization expired. Reconnect the mailbox.");
  const refreshed = await response.json();
  const expiresAt = new Date(Date.now() + Number(refreshed.expires_in ?? 3600) * 1000).toISOString();
  const encryptedAccess = await encryptToken(refreshed.access_token);
  const { error: saveError } = await supabase.from("gmail_mailbox_tokens").update({
    access_token_ciphertext: encryptedAccess.ciphertext,
    access_token_iv: encryptedAccess.iv,
    expires_at: expiresAt,
    updated_at: new Date().toISOString(),
  }).eq("connection_id", connectionId);
  if (saveError) throw saveError;
  return refreshed.access_token as string;
}

export async function gmailApi<T>(accessToken: string, path: string): Promise<T> {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    const message = response.status === 401 || response.status === 403
      ? "Gmail access was revoked or expired. Reconnect the mailbox."
      : `Gmail API request failed (${response.status}).`;
    throw new Error(message);
  }
  return await response.json() as T;
}
