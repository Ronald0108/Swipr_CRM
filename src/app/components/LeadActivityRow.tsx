'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useApp } from '../providers';
import { PracticeHint, usePractice } from '../demo/PracticeContext';
import type { ActivityItem } from '../contexts/ActivityContext';
import { actionMeta } from '../lib/constants';
import { timeAgo } from '../lib/utils';
import { pushHubSpotCallOutcome, readGmailLeadMessage } from '../services/activityService';

const readerButton = 'whitespace-nowrap rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-neutral-700 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800';

export function LeadActivityRow({ item, organizationId }: { item: ActivityItem; organizationId?: string }) {
  const practice = usePractice();
  const [expanded, setExpanded] = useState(false);
  const readerId = useId();
  const meta = actionMeta[item.action];
  const Icon = meta.Icon;
  const subject = item.metadata?.subject;
  const outcome = item.metadata?.status;
  const canPushCall = item.action === 'call' && typeof outcome === 'string' &&
    outcome !== 'initiated' && (!!practice || /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(item.id));
  const gmailMessageRowId = item.gmailMessageRowId;
  const title = gmailMessageRowId
    ? item.metadata?.direction === 'sent' ? 'Email sent' : 'Email received'
    : meta.label;

  return (
    <div className="rounded-xl bg-neutral-100 px-3 py-2.5 dark:bg-neutral-900">
      <div className="flex items-center gap-3">
        <Icon className="h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-neutral-900 dark:text-white">{title}</p>
          {gmailMessageRowId && typeof subject === 'string' && subject && (
            <p className="mt-0.5 truncate text-xs text-neutral-600 dark:text-neutral-300">{subject}</p>
          )}
          <p className="text-xs text-neutral-600 dark:text-neutral-300">{item.timestamp.toLocaleString()}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[10px] text-neutral-500 dark:text-neutral-400">{timeAgo(item.timestamp)}</span>
          {organizationId && gmailMessageRowId && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={readerId}
              onClick={() => setExpanded((previous) => !previous)}
              className={readerButton}
            >
              {expanded ? 'Hide email' : 'Read email'}
            </button>
          )}
        </div>
      </div>
      {practice && canPushCall && (
        <p className="mt-2 whitespace-pre-wrap break-words text-sm">{String(outcome)} · {String(item.metadata?.notes ?? '')}</p>
      )}
      {(organizationId || practice) && canPushCall && (
        <HubSpotCallAction organizationId={organizationId} leadId={item.leadId} activityId={item.id} />
      )}
      {organizationId && gmailMessageRowId && (
        <div id={readerId} hidden={!expanded}>
          {expanded && (
            <MessageBody organizationId={organizationId} leadId={item.leadId} messageId={gmailMessageRowId} />
          )}
        </div>
      )}
    </div>
  );
}

function HubSpotCallAction({ organizationId, leadId, activityId }: {
  organizationId?: string;
  leadId: string;
  activityId: string;
}) {
  const practice = usePractice();
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'synced' | 'already_synced'>();
  const [error, setError] = useState('');
  const confirmDialog = useRef<HTMLDialogElement>(null);
  const confirmTitleId = useId();
  const confirmDescriptionId = useId();

  const push = async () => {
    confirmDialog.current?.close();
    if (practice) {
      practice.send(activityId);
      if (app.undoLead === leadId && !app.undoField) app.clearUndo();
      return;
    }
    if (!organizationId) return;
    setBusy(true);
    setError('');
    try {
      setStatus(await pushHubSpotCallOutcome(organizationId, leadId, activityId));
      if (app.undoLead === leadId && !app.undoField) app.clearUndo();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not update HubSpot.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {status || practice?.sent.includes(activityId) ? (
        <span role="status" className="text-xs text-neutral-600 dark:text-neutral-300">
          {practice || status === 'synced' ? 'HubSpot updated' : 'Already synced to HubSpot'}
        </span>
      ) : (
        <button type="button" onClick={() => confirmDialog.current?.showModal()} disabled={busy} aria-haspopup="dialog" className={readerButton}>
          {busy ? 'Updating HubSpot...' : 'Update HubSpot'}
        </button>
      )}
      <dialog
        ref={confirmDialog}
        aria-labelledby={confirmTitleId}
        aria-describedby={confirmDescriptionId}
        onKeyDown={(event) => event.stopPropagation()}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-neutral-300 bg-white p-5 text-neutral-900 shadow-xl backdrop:bg-black/60 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
      >
        <PracticeHint>5 of 8 · Confirm to send this one practice note.</PracticeHint>
        <h2 id={confirmTitleId} className="text-base font-semibold">Update HubSpot?</h2>
        <p id={confirmDescriptionId} className="mt-2 text-sm text-neutral-600 dark:text-neutral-300">
          Send this call outcome and its notes to the linked HubSpot contact.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => confirmDialog.current?.close()} className={readerButton}>Cancel</button>
          <button type="button" onClick={push} className="rounded-lg bg-neutral-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-700 dark:bg-neutral-200 dark:text-neutral-900 dark:hover:bg-white">
            Confirm update
          </button>
        </div>
      </dialog>
      {error && <span role="alert" className="text-xs text-neutral-600 dark:text-neutral-300">{error}</span>}
    </div>
  );
}

type MessageState =
  | { status: 'loading' }
  | { status: 'ready'; text: string }
  | { status: 'error'; message: string };

function MessageBody({ organizationId, leadId, messageId }: {
  organizationId: string;
  leadId: string;
  messageId: string;
}) {
  const [message, setMessage] = useState<MessageState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void readGmailLeadMessage(organizationId, leadId, messageId, controller.signal).then(
      (text) => {
        if (!controller.signal.aborted) setMessage({ status: 'ready', text });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setMessage({ status: 'error', message: error instanceof Error ? error.message : 'Could not read this email.' });
        }
      },
    );
    return () => controller.abort();
  }, [organizationId, leadId, messageId, attempt]);

  return (
    <div className="mt-3 rounded-lg border border-neutral-200 bg-white p-3 text-sm text-neutral-800 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-200">
      {message.status === 'loading' && <p role="status">Loading email...</p>}
      {message.status === 'error' && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert">{message.message}</p>
          <button
            type="button"
            className={readerButton}
            onClick={() => {
              setMessage({ status: 'loading' });
              setAttempt((previous) => previous + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}
      {message.status === 'ready' && (
        <p className="whitespace-pre-wrap break-words leading-relaxed">{message.text || 'This email has no text content.'}</p>
      )}
    </div>
  );
}
