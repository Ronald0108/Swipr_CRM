'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useApp } from '@/app/providers';
import { CRM_PROVIDER_INFO, CrmProvider } from '@/app/contexts/CrmContext';
import { supabase } from '@/lib/supabase';
import { Loader2, RefreshCw, Unplug, ArrowDownToLine, ArrowLeft, ArrowUpFromLine, Repeat2, ExternalLink, CheckCircle2, AlertCircle, Inbox } from 'lucide-react';

interface GmailConnection {
  id: string;
  email_address: string;
  status: 'active' | 'error' | 'disconnected';
  last_synced_at: string | null;
  last_sync_count: number;
  last_sync_error: string | null;
}

export default function IntegrationsPage() {
  const searchParams = useSearchParams();
  const {
    connections,
    crmAction,
    crmActionProvider,
    crmError,
    crmBusy,
    startOAuth,
    runCrmAction,
    getConnection,
    activeOrganization,
  } = useApp();

  const [gmailConnection, setGmailConnection] = useState<GmailConnection | null>(null);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [gmailAction, setGmailAction] = useState<'connect' | 'sync' | 'disconnect' | null>(null);
  const [gmailMessage, setGmailMessage] = useState('');
  const [gmailError, setGmailError] = useState('');

  const providers: CrmProvider[] = ['hubspot', 'salesforce'];

  const loadGmailConnection = useCallback(async () => {
    if (!activeOrganization) {
      setGmailConnection(null);
      return;
    }
    setGmailLoading(true);
    const { data, error } = await supabase
      .from('gmail_mailbox_connections')
      .select('id, email_address, status, last_synced_at, last_sync_count, last_sync_error')
      .eq('organization_id', activeOrganization.id)
      .maybeSingle();
    if (error) setGmailError(error.message);
    else setGmailConnection((data as GmailConnection | null) ?? null);
    setGmailLoading(false);
  }, [activeOrganization]);

  useEffect(() => {
    void loadGmailConnection();
  }, [loadGmailConnection]);

  useEffect(() => {
    const gmailStatus = searchParams.get('gmail');
    if (!gmailStatus) return;
    if (gmailStatus === 'connected') {
      setGmailMessage('Gmail connected. Sync recent emails when you are ready.');
      void loadGmailConnection();
    } else if (gmailStatus === 'error') {
      setGmailError('Gmail could not be connected. Check the Google consent step and try again.');
    }
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('gmail');
    window.history.replaceState({}, '', cleanUrl.toString());
  }, [loadGmailConnection, searchParams]);

  const connectGmail = async () => {
    if (!activeOrganization) return;
    setGmailAction('connect');
    setGmailError('');
    setGmailMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('gmail-oauth-start', {
        body: {
          organizationId: activeOrganization.id,
          redirectTo: `${window.location.origin}${window.location.pathname}`,
        },
      });
      if (error) throw error;
      if (!data?.authUrl) throw new Error('Google did not return a sign-in URL.');
      window.location.assign(data.authUrl);
    } catch (error) {
      setGmailError(error instanceof Error ? error.message : 'Could not connect Gmail.');
      setGmailAction(null);
    }
  };

  const syncGmail = async () => {
    if (!activeOrganization) return;
    setGmailAction('sync');
    setGmailError('');
    setGmailMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('gmail-sync-metadata', {
        body: { organizationId: activeOrganization.id },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setGmailMessage(`Synced ${data?.matched ?? 0} matched emails from ${data?.scanned ?? 0} recent messages.`);
      await loadGmailConnection();
    } catch (error) {
      setGmailError(error instanceof Error ? error.message : 'Gmail sync failed.');
      await loadGmailConnection();
    } finally {
      setGmailAction(null);
    }
  };

  const disconnectGmail = async () => {
    if (!activeOrganization) return;
    setGmailAction('disconnect');
    setGmailError('');
    setGmailMessage('');
    try {
      const { error } = await supabase.functions.invoke('gmail-disconnect', {
        body: { organizationId: activeOrganization.id },
      });
      if (error) throw error;
      setGmailMessage('Gmail disconnected. Previously synced lead email history remains available.');
      await loadGmailConnection();
    } catch (error) {
      setGmailError(error instanceof Error ? error.message : 'Could not disconnect Gmail.');
    } finally {
      setGmailAction(null);
    }
  };

  return (
    <div className="integrations-page mx-auto max-w-4xl p-4 sm:p-8">
      <Link
        href="/dashboard"
        className="sticky top-2 z-10 mb-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-neutral-300 bg-neutral-100 px-3 text-sm font-semibold text-neutral-700 transition-colors hover:bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Back to dashboard
      </Link>
      <div className="mb-8">
        <h1 className="mb-2 font-display text-2xl font-bold text-neutral-900 dark:text-white">Integrations</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">Manage your email inbox and CRM connections.</p>
      </div>

      {crmError && (
        <div className="mb-6 rounded-xl px-4 py-3 text-sm flex items-start gap-3 bg-rose-500/10 border border-rose-500/20 text-rose-300">
          <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
          <span>{crmError}</span>
        </div>
      )}

      <section
        id="email-inbox"
        aria-labelledby="email-inbox-heading"
        className="mb-8 scroll-mt-16 rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-6"
      >
        <h2 id="email-inbox-heading" className="mb-4 text-lg font-semibold text-white">Email Inbox</h2>
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-neutral-700 bg-neutral-900 text-neutral-300">
              <Inbox aria-hidden="true" className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">Gmail</h3>
              <p className="mt-0.5 text-xs text-neutral-400">Read-only access</p>
            </div>
          </div>
          {gmailConnection?.status === 'active' ? (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-400/10 px-2 py-1 text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" /> Connected
            </span>
          ) : (
            <span className="rounded-md bg-neutral-500/10 px-2 py-1 text-xs font-medium text-neutral-400">
              {gmailConnection?.status === 'error' ? 'Reconnect required' : 'Disconnected'}
            </span>
          )}
        </div>

        <p className="mb-4 break-words text-sm text-neutral-300">
          {gmailConnection?.status === 'active'
            ? `Connected as ${gmailConnection.email_address}. Only message headers are stored; email bodies are never imported.`
            : gmailConnection?.status === 'error' && gmailConnection.email_address
              ? `${gmailConnection.email_address} needs to reconnect. Previously synced message metadata remains available.`
              : 'Connect Gmail to bring the last 30 days of sent and received email history into Swipr for matching leads.'}
        </p>
        {gmailConnection?.last_synced_at && (
          <p className="mb-4 text-xs text-neutral-500">
            Last synced {new Date(gmailConnection.last_synced_at).toLocaleString()} · {gmailConnection.last_sync_count} matched emails
          </p>
        )}
        {gmailConnection?.last_sync_error && (
          <p className="mb-4 text-xs text-amber-300">{gmailConnection.last_sync_error}</p>
        )}
        {gmailError && (
          <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {gmailError}
          </div>
        )}
        {gmailMessage && <p role="status" className="mb-4 text-xs text-emerald-300">{gmailMessage}</p>}

        <div className="flex flex-wrap gap-2.5">
          {gmailConnection?.status === 'active' ? (
            <>
              <button
                type="button"
                onClick={() => void syncGmail()}
                disabled={gmailLoading || gmailAction !== null || !activeOrganization}
                className="inline-flex items-center gap-2 rounded-xl bg-neutral-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-600 disabled:opacity-50"
              >
                {gmailAction === 'sync' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Sync recent emails
              </button>
              <button
                type="button"
                onClick={() => void disconnectGmail()}
                disabled={gmailAction !== null}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                {gmailAction === 'disconnect' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unplug className="h-4 w-4" />}
                Disconnect
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void connectGmail()}
              disabled={gmailLoading || gmailAction !== null || !activeOrganization}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-neutral-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-600 disabled:opacity-50 sm:w-auto"
            >
              {gmailAction === 'connect' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
              Connect Gmail
            </button>
          )}
        </div>
        <p className="mt-4 text-xs leading-5 text-neutral-400">
          Open a lead and select <strong className="font-semibold text-neutral-300">Emails</strong> to see matched messages. CRM imports check for recent Gmail history automatically.
        </p>
      </section>

      <h2 className="mb-3 text-lg font-semibold text-neutral-900 dark:text-white">CRM Connections</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {providers.map((provider) => {
          const info = CRM_PROVIDER_INFO[provider];
          const connection = getConnection(provider);
          const isActing = crmActionProvider === provider;

          return (
            <div
              key={provider}
              className={`border p-6 rounded-2xl transition-all duration-300 ${
                connection
                  ? 'border-neutral-800 bg-neutral-900'
                  : 'border-neutral-800 bg-neutral-950'
              }`}
            >
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs"
                    style={{
                      background: info.bgColor,
                      border: `1px solid ${info.borderColor}`,
                      color: info.accentColor,
                    }}
                  >
                    {info.label.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-white">{info.label}</h3>
                    {connection && (
                      <p className="text-xs text-emerald-400 mt-0.5 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        Connected
                      </p>
                    )}
                  </div>
                </div>

                {!connection && (
                  <div className="bg-neutral-500/10 text-neutral-400 text-xs px-2 py-1 rounded-md font-medium">
                    Disconnected
                  </div>
                )}
              </div>

              <p className="text-sm text-neutral-400 mb-6 min-h-[48px]">
                {connection
                  ? `Connected as ${connection.account_name ?? 'Org'} (ID: ${connection.portal_id ?? 'N/A'}).`
                  : info.description}
              </p>

              {connection && connection.last_synced_at && (
                <p className="text-xs text-neutral-500 mb-4">
                  Last synced: {new Date(connection.last_synced_at).toLocaleString()}
                </p>
              )}

              <div className="flex flex-wrap gap-2.5">
                {!connection ? (
                  <button
                    onClick={() => void startOAuth(provider)}
                    disabled={crmBusy}
                    className="inline-flex items-center justify-center gap-2 bg-neutral-700 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-neutral-600 transition-colors w-full disabled:opacity-40"
                  >
                    {isActing && crmAction === 'connect' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Connecting...
                      </>
                    ) : (
                      <>
                        <ExternalLink className="w-4 h-4" />
                        Connect {info.label}
                      </>
                    )}
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => void runCrmAction(provider, 'sync')}
                      disabled={crmBusy}
                      className="inline-flex items-center justify-center gap-2 bg-neutral-900 hover:bg-neutral-800 text-white border border-neutral-800 px-4 py-2 rounded-xl text-xs font-semibold transition-colors disabled:opacity-40"
                    >
                      {isActing && crmAction === 'sync' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Repeat2 className="w-3.5 h-3.5" />
                      )}
                      Sync
                    </button>
                    <button
                      onClick={() => void runCrmAction(provider, 'import')}
                      disabled={crmBusy}
                      className="inline-flex items-center justify-center gap-2 bg-neutral-900 hover:bg-neutral-800 text-white border border-neutral-800 px-4 py-2 rounded-xl text-xs font-semibold transition-colors disabled:opacity-40"
                    >
                      {isActing && crmAction === 'import' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                      )}
                      Import
                    </button>
                    <button
                      onClick={() => void runCrmAction(provider, 'export')}
                      disabled={crmBusy}
                      className="inline-flex items-center justify-center gap-2 bg-neutral-900 hover:bg-neutral-800 text-white border border-neutral-800 px-4 py-2 rounded-xl text-xs font-semibold transition-colors disabled:opacity-40"
                    >
                      {isActing && crmAction === 'export' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ArrowUpFromLine className="w-3.5 h-3.5" />
                      )}
                      Export
                    </button>
                    <button
                      onClick={() => void runCrmAction(provider, 'disconnect')}
                      disabled={crmBusy}
                      className="inline-flex items-center justify-center gap-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 px-3 py-2 rounded-xl text-xs font-semibold transition-colors disabled:opacity-40 ml-auto"
                    >
                      {isActing && crmAction === 'disconnect' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Unplug className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
