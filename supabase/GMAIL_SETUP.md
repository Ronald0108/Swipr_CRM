# Gmail metadata sync setup

Gmail sync uses the Google Gmail API from Supabase Edge Functions. The browser receives only connection status and matched message metadata; OAuth tokens stay encrypted in Supabase.

1. In Google Cloud, enable the Gmail API and configure an OAuth consent screen for the app.
2. Create a Web application OAuth client. Add this exact redirect URI:

   `https://<your-supabase-project-ref>.supabase.co/functions/v1/gmail-oauth-callback`

3. Set these Supabase function secrets:

   - `GMAIL_CLIENT_ID`
   - `GMAIL_CLIENT_SECRET`
   - `GMAIL_TOKEN_ENCRYPTION_KEY` (a long random secret; if omitted, the service role key is used)

4. Apply the Gmail mailbox and lead email history/drafts migrations. Deploy `gmail-oauth-start`, `gmail-oauth-callback`, `gmail-sync-metadata`, `gmail-disconnect`, and the HubSpot and Salesforce import and sync functions before deploying the app.
5. For local development, add the local callback URL to the OAuth client and use the local Supabase project URL in `SUPABASE_URL`.

Google may require OAuth app verification before users outside the configured test-user list can grant the restricted Gmail read scope. Review Google's [Gmail API OAuth verification requirements](https://developers.google.com/workspace/gmail/api/auth/scopes) before making the integration public.

The connection requests `gmail.readonly` plus basic OpenID email identity. Manual sync from Integrations checks up to 30 days on its first run, then checks from the previous sync time with a five-minute overlap. After a HubSpot or Salesforce import, the app looks up the last 30 days of Gmail history for the leads processed by that import. This lookup does not advance the manual sync timestamp. Matched message headers appear in the lead's Emails filter. Message bodies and attachments stay in Gmail.

Email drafts are saved in Swipr per user and lead. Drafting works without a Gmail connection.
