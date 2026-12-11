'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, ExternalLink, Inbox, Loader2, RefreshCw, Unplug } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface GmailConnection {
  id: string;
  organization_id: string;
  email_address: string;
  status: 'active' | 'error' | 'disconnected';
  last_synced_at: string | null;
  last_sync_count: number;
  last_sync_error: string | null;
}

export function GmailIntegration({ organizationId }: { organizationId?: string }) {
  const searchParams = useSearchParams();
  const [loadedGmailConnection, setLoadedGmailConnection] = useState<GmailConnection | null>(null);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [gmailAction, setGmailAction] = useState<'connect' | 'sync' | 'disconnect' | null>(null);
  const [gmailMessage, setGmailMessage] = useState('');
  const [gmailError, setGmailError] = useState('');
  const gmailConnectionRequest = useRef(0);
  const gmailSection = useRef<HTMLElement>(null);
  const titleId = useId();

  const gmailConnection = loadedGmailConnection?.organization_id === organizationId ? loadedGmailConnection : null;
  const gmailConnected = gmailConnection?.status === 'active';

  const loadGmailConnection = useCallback(async () => {
    const request = ++gmailConnectionRequest.current;
    if (!organizationId) {
      setLoadedGmailConnection(null);
      setGmailLoading(false);
      return;
    }
    setGmailLoading(true);
    const { data, error } = await supabase
      .from('gmail_mailbox_connections')
      .select('id, organization_id, email_address, status, last_synced_at, last_sync_count, last_sync_error')
      .eq('organization_id', organizationId)
      .maybeSingle<GmailConnection>();
    if (request !== gmailConnectionRequest.current) return;
    if (error) setGmailError(error.message);
    else setLoadedGmailConnection(data);
    setGmailLoading(false);
  }, [organizationId]);

  useEffect(() => {
    void loadGmailConnection();
  }, [loadGmailConnection]);

  useEffect(() => {
    const gmailStatus = searchParams.get('gmail');
    if (!gmailStatus && searchParams.get('integrations') !== 'open') return;
    if (gmailStatus === 'connected') {
      setGmailMessage('Gmail connected. Sync recent emails when you are ready.');
    } else if (gmailStatus === 'error') {
      setGmailError('Gmail could not be connected. Check the Google consent step and try again.');
    }
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('gmail');
    cleanUrl.searchParams.delete('integrations');
    if (cleanUrl.hash.startsWith('#email-inbox')) cleanUrl.hash = '';
    window.history.replaceState(null, '', cleanUrl);
    gmailSection.current?.scrollIntoView({ block: 'start' });
  }, [searchParams]);

  const connectGmail = async () => {
    if (!organizationId) return;
    setGmailAction('connect');
    setGmailError('');
    setGmailMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('gmail-oauth-start', {
        body: {
          organizationId,
          redirectTo: `${window.location.origin}/dashboard`,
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
    if (!organizationId) return;
    setGmailAction('sync');
    setGmailError('');
    setGmailMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('gmail-sync-metadata', {
        body: { organizationId },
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
    if (!organizationId) return;
    setGmailAction('disconnect');
    setGmailError('');
    setGmailMessage('');
    try {
      const { error } = await supabase.functions.invoke('gmail-disconnect', {
        body: { organizationId },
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
    <section
      ref={gmailSection}
      aria-labelledby={titleId}
      className="scroll-mt-4 rounded-2xl border border-[var(--border-subtle)] p-4"
    >
      <h2 id={titleId} className="mb-4 text-sm font-semibold text-[var(--text-primary)]">Email Inbox</h2>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--input-bg)] text-[var(--text-secondary)]">
            <Inbox aria-hidden="true" className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Gmail</h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Read-only access</p>
          </div>
        </div>
        {gmailConnected ? (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-400/10 px-2 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" /> Connected
          </span>
        ) : (
          <span className="rounded-md bg-neutral-500/10 px-2 py-1 text-xs font-medium text-[var(--text-secondary)]">
            {gmailConnection?.status === 'error' ? 'Reconnect required' : 'Disconnected'}
          </span>
        )}
      </div>

      <dl className="mb-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--input-bg)] px-4 py-3">
        <dt className="text-xs font-medium text-[var(--text-secondary)]">
          {gmailConnection?.email_address && !gmailConnected ? 'Previously connected Gmail address' : 'Connected Gmail address'}
        </dt>
        <dd className="mt-1 break-all text-sm font-semibold text-[var(--text-primary)]">
          {gmailConnection?.email_address || (gmailLoading ? 'Checking connection...' : 'No Gmail account connected')}
        </dd>
      </dl>
      <p className="mb-4 text-sm text-[var(--text-secondary)]">
        {gmailConnected
          ? 'Swipr syncs message headers from this mailbox.'
          : gmailConnection?.status === 'error'
            ? 'Reconnect this mailbox to resume syncing. Previously synced email history remains available.'
            : 'Connect Gmail to bring the last 30 days of sent and received email history into Swipr for matching leads.'}
      </p>
      {gmailConnection?.last_synced_at && (
        <p className="mb-4 text-xs text-[var(--text-tertiary)]">
          Last synced {new Date(gmailConnection.last_synced_at).toLocaleString()} · {gmailConnection.last_sync_count} matched emails
        </p>
      )}
      {gmailConnection?.last_sync_error && (
        <p className="mb-4 text-xs text-amber-700 dark:text-amber-300">{gmailConnection.last_sync_error}</p>
      )}
      {gmailError && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {gmailError}
        </div>
      )}
      {gmailMessage && <p role="status" className="mb-4 text-xs text-emerald-700 dark:text-emerald-300">{gmailMessage}</p>}

      <div className="flex flex-wrap gap-2.5">
        {gmailConnected ? (
          <>
            <button
              type="button"
              onClick={() => void syncGmail()}
              disabled={gmailLoading || gmailAction !== null || !organizationId}
              className="inline-flex items-center gap-2 rounded-xl bg-neutral-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-600 disabled:opacity-50"
            >
              {gmailAction === 'sync' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Sync recent emails
            </button>
            <button
              type="button"
              onClick={() => void disconnectGmail()}
              disabled={gmailAction !== null}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-700 dark:text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              {gmailAction === 'disconnect' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unplug className="h-4 w-4" />}
              Disconnect
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void connectGmail()}
            disabled={gmailLoading || gmailAction !== null || !organizationId}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-neutral-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-600 disabled:opacity-50 sm:w-auto"
          >
            {gmailAction === 'connect' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
            Connect Gmail
          </button>
        )}
      </div>
      <p className="mt-4 text-xs leading-5 text-[var(--text-secondary)]">
        Open a lead and select <strong className="font-semibold text-[var(--text-secondary)]">Emails</strong> to see matched messages. CRM imports check for recent Gmail history automatically.
      </p>
    </section>
  );
}
