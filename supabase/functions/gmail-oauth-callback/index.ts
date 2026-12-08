import {
  encryptToken,
  exchangeGoogleCode,
  getAdminClient,
  gmailApi,
  requireEnv,
} from "../_shared/gmail.ts";

function withResult(redirectTo: string, result: "connected" | "error") {
  const target = new URL(redirectTo);
  target.searchParams.set("gmail", result);
  return Response.redirect(target.toString(), 302);
}

Deno.serve(async (req) => {
  const params = new URL(req.url).searchParams;
  const state = params.get("state");
  const code = params.get("code");
  let redirectTo = Deno.env.get("APP_ORIGIN") ?? "http://localhost:3000/dashboard/settings/integrations";
  try {
    if (!state) throw new Error("Missing OAuth state.");
    const supabase = getAdminClient();
    const { data: oauthState, error: stateError } = await supabase
      .from("gmail_oauth_states")
      .select("*")
      .eq("state", state)
      .single();
    if (stateError || !oauthState) throw new Error("Invalid OAuth state.");
    redirectTo = oauthState.redirect_to;
    if (new Date(oauthState.expires_at).getTime() < Date.now()) throw new Error("OAuth state expired.");
    if (params.get("error")) throw new Error("Gmail access was not approved.");
    if (!code) throw new Error("Missing OAuth authorization code.");

    const callbackUri = `${requireEnv("SUPABASE_URL")}/functions/v1/gmail-oauth-callback`;
    const tokenData = await exchangeGoogleCode(code, callbackUri);
    if (!tokenData.refresh_token) throw new Error("Google did not return offline access. Reconnect and approve access.");
    if (!String(tokenData.scope ?? "").includes("https://www.googleapis.com/auth/gmail.readonly")) {
      throw new Error("Read-only Gmail permission was not granted.");
    }
    const profile = await gmailApi<{ emailAddress: string }>(tokenData.access_token, "profile");
    const expiresAt = new Date(Date.now() + Number(tokenData.expires_in ?? 3600) * 1000).toISOString();
    const { data: previousConnection, error: previousConnectionError } = await supabase
      .from("gmail_mailbox_connections")
      .select("id, email_address")
      .eq("organization_id", oauthState.organization_id)
      .maybeSingle();
    if (previousConnectionError) throw previousConnectionError;
    const isDifferentMailbox = previousConnection &&
      previousConnection.email_address.toLowerCase() !== profile.emailAddress.toLowerCase();
    if (isDifferentMailbox) {
      const { error: deleteError } = await supabase
        .from("gmail_messages")
        .delete()
        .eq("connection_id", previousConnection.id);
      if (deleteError) throw deleteError;
    }
    const { data: connection, error: connectionError } = await supabase
      .from("gmail_mailbox_connections")
      .upsert({
        organization_id: oauthState.organization_id,
        user_id: oauthState.user_id,
        email_address: profile.emailAddress,
        status: "active",
        connected_at: new Date().toISOString(),
        ...(isDifferentMailbox ? { last_synced_at: null, last_sync_count: 0 } : {}),
        last_sync_error: null,
        updated_at: new Date().toISOString(),
      }, { onConflict: "organization_id" })
      .select("id")
      .single();
    if (connectionError) throw connectionError;

    const access = await encryptToken(tokenData.access_token);
    const refresh = await encryptToken(tokenData.refresh_token);
    const { error: tokenError } = await supabase.from("gmail_mailbox_tokens").upsert({
      connection_id: connection.id,
      access_token_ciphertext: access.ciphertext,
      access_token_iv: access.iv,
      refresh_token_ciphertext: refresh.ciphertext,
      refresh_token_iv: refresh.iv,
      expires_at: expiresAt,
      updated_at: new Date().toISOString(),
    }, { onConflict: "connection_id" });
    if (tokenError) throw tokenError;

    await supabase.from("gmail_oauth_states").delete().eq("state", state);
    return withResult(redirectTo, "connected");
  } catch (error) {
    console.error("Gmail OAuth callback failed:", error);
    return withResult(redirectTo, "error");
  }
});
