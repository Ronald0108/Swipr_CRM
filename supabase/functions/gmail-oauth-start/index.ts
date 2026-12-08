import {
  assertOrganizationMember,
  getAuthenticatedUser,
  jsonResponse,
  optionsResponse,
  requireEnv,
} from "../_shared/gmail.ts";

const GMAIL_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.readonly",
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  try {
    const { supabase, user } = await getAuthenticatedUser(req);
    const { organizationId, redirectTo } = await req.json();
    if (typeof organizationId !== "string" || typeof redirectTo !== "string") {
      throw new Error("Workspace and return address are required.");
    }
    await assertOrganizationMember(supabase, user.id, organizationId);

    const redirectUrl = new URL(redirectTo);
    const requestOrigin = req.headers.get("origin");
    if (!requestOrigin || redirectUrl.origin !== requestOrigin ||
      (redirectUrl.protocol !== "https:" && redirectUrl.hostname !== "localhost" && redirectUrl.hostname !== "127.0.0.1")) {
      throw new Error("Invalid return address.");
    }

    const state = crypto.randomUUID();
    const { error } = await supabase.from("gmail_oauth_states").insert({
      state,
      user_id: user.id,
      organization_id: organizationId,
      redirect_to: redirectUrl.toString(),
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    if (error) throw error;

    const callbackUri = `${requireEnv("SUPABASE_URL")}/functions/v1/gmail-oauth-callback`;
    const params = new URLSearchParams({
      client_id: requireEnv("GMAIL_CLIENT_ID"),
      redirect_uri: callbackUri,
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      scope: GMAIL_SCOPES.join(" "),
      state,
    });
    return jsonResponse({ authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Could not start Gmail connection." }, 400);
  }
});
