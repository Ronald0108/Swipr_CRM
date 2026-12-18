'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useSearchParams } from 'next/navigation';
import { RefreshCw, X, Unplug, ArrowDownToLine, ArrowUpFromLine, Repeat2, ExternalLink, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { useApp } from '@/app/providers';
import { type ExportReview, CRM_PROVIDER_INFO, type CrmProvider as CrmProviderType } from '@/app/contexts/CrmContext';
import { GmailIntegration } from './GmailIntegration';

/** CRM Provider brand logos (inline SVG for crisp rendering) */
function ProviderLogo({ provider, size = 24 }: { provider: CrmProviderType; size?: number }) {
  const info = CRM_PROVIDER_INFO[provider];
  return (
    <div className="flex items-center justify-center rounded-xl"
      style={{ width: size + 12, height: size + 12, background: info.bgColor, border: `1px solid ${info.borderColor}` }}>
      <span className="font-bold" style={{ fontSize: size * 0.5, color: info.accentColor }}>
        {info.label.slice(0, 2).toUpperCase()}
      </span>
    </div>
  );
}

/** Connection status indicator */
function StatusDot({ status }: { status: string }) {
  const colors: Record<string, string> = {
    active: '#10B981',
    error: '#F59E0B',
    disconnected: '#6B7280',
  };
  return (
    <span className="relative flex h-2.5 w-2.5">
      <span className="absolute inline-flex h-full w-full rounded-full opacity-50"
        style={{ backgroundColor: colors[status] ?? '#6B7280', animation: status === 'active' ? 'pulse-glow 2s infinite' : 'none' }} />
      <span className="relative inline-flex rounded-full h-2.5 w-2.5"
        style={{ backgroundColor: colors[status] ?? '#6B7280' }} />
    </span>
  );
}

export function CrmModal() {
  const searchParams = useSearchParams();
  const {
    demoMode, activeOrganization, reviewAction, reviewContacts, connections, saving,
    showCrmModal, setShowCrmModal,
    syncRuns, crmAction, crmActionProvider, crmError, crmResult, crmBusy,
    startOAuth, runCrmAction, getConnection,
  } = useApp();
  const [counts,setCounts] = useState<Record<string,ExportReview | undefined>>({});
  const [unavailable,setUnavailable] = useState<string[]>([]);
  useEffect(()=>{
    if(!showCrmModal || crmBusy || saving) return;
    let active=true;
    setCounts({});
    setUnavailable([]);
    for(const {provider} of connections){
      if(provider!=='hubspot' && provider!=='salesforce') continue;
      reviewContacts(provider).then(review=>{
        if(active) setCounts(prev=>({...prev,[provider]:review}));
      },()=>{if(active) setUnavailable(prev=>[...prev,provider]);});
    }
    return ()=>{active=false;};
  },[connections,showCrmModal,crmBusy,saving,reviewContacts]);
  const gmailStatus = searchParams.get('gmail');
  const openingFromLink = searchParams.get('integrations') === 'open';

  useEffect(() => {
    if (!demoMode && (openingFromLink || gmailStatus === 'connected' || gmailStatus === 'error')) {
      setShowCrmModal(true);
    }
  }, [demoMode, gmailStatus, openingFromLink, setShowCrmModal]);

  const allProviders: CrmProviderType[] = ['hubspot', 'salesforce', 'pipedrive', 'zoho'];

  return (
    <AnimatePresence>
      {showCrmModal ? (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={(event) => { if (event.target === event.currentTarget) setShowCrmModal(false); }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 18 }}
            transition={{ type: 'spring', stiffness: 300, damping: 28 }}
            className="integrations-dialog flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-white shadow-2xl dark:bg-neutral-950"
          >
            {reviewAction && <ContactReview key={activeOrganization?.id} action={reviewAction} />}
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between px-4 py-4 sm:px-6"
              style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--input-bg)]">
                  <RefreshCw className="h-5 w-5 text-[var(--text-secondary)]" />
                </div>
                <div>
                  <h3 className="text-[var(--text-primary)] text-lg font-semibold tracking-tight">Integrations</h3>
                  <p className="text-[var(--text-secondary)] text-xs">Manage CRM connections and email history.</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close Integrations"
                onClick={() => setShowCrmModal(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors hover:bg-[var(--input-bg)]"
              >
                <X className="w-4 h-4 text-[var(--text-tertiary)]" />
              </button>
            </div>

            <div className="min-h-0 space-y-4 overflow-y-auto p-4 sm:p-6">
              {demoMode && <p className="text-xs text-[var(--text-secondary)]">Practice session · Import and export use sample HubSpot data.</p>}
              {/* Error Banner */}
              {crmError && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
                  className="rounded-xl px-4 py-3 text-sm flex items-start gap-3"
                  style={{ background: 'rgba(244, 63, 94, 0.08)', border: '1px solid rgba(244, 63, 94, 0.2)' }}
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
                  <span className="text-rose-300/90 text-xs">{crmError}</span>
                </motion.div>
              )}

              {/* Sync Result */}
              {crmResult && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
                  className="grid grid-cols-4 gap-2"
                >
                  {([
                    ['Created', crmResult.created, 'border-emerald-500/20 bg-emerald-500/5'],
                    ['Updated', crmResult.updated, 'border-[var(--border-subtle)] bg-[var(--input-bg)]'],
                    ['Skipped', crmResult.skipped, 'border-amber-500/20 bg-amber-500/5'],
                    ['Failed', crmResult.failed, 'border-rose-500/20 bg-rose-500/5'],
                  ] as const).map(([label, value, tone]) => (
                    <div key={label} className={`rounded-xl border px-3 py-2.5 text-center ${tone}`}>
                      <p className="text-[var(--text-primary)] text-lg font-bold tabular-nums">{value}</p>
                      <p className="text-[var(--text-secondary)] text-[10px] font-medium">{label}</p>
                    </div>
                  ))}
                </motion.div>
              )}

              {!!crmResult?.errors.length && (
                <div role="status" className="text-sm text-neutral-700 dark:text-neutral-200">

                  {crmResult.errors.slice(0, 3).map((error, index) => <p key={index}>{error}</p>)}
                </div>
              )}
              {/* CRM Provider Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {allProviders.map((provider, i) => {
                  const info = CRM_PROVIDER_INFO[provider];
                  const connection = getConnection(provider);
                  const review=counts[provider];
                  const total=review ? review.summary.created+review.summary.modified : 0;
                  const lastRun = syncRuns[provider];
                  const isActingOnThis = crmActionProvider === provider;

                  return (
                    <motion.div
                      key={provider}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.05, duration: 0.3 }}
                      className="rounded-2xl overflow-hidden"
                      style={{
                        background: 'var(--input-bg)',
                        border: connection ? `1px solid ${info.borderColor}` : '1px solid var(--border-subtle)',
                      }}
                    >
                      {/* Provider Header */}
                      <div className="px-4 py-3 flex items-center gap-3">
                        <ProviderLogo provider={provider} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[var(--text-primary)] text-sm font-semibold">{info.label}</span>
                            {connection && <StatusDot status={connection.status} />}
                            {!info.available && (
                              <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-md"
                                style={{ background: 'var(--input-bg)', color: 'var(--text-tertiary)' }}>
                                COMING SOON
                              </span>
                            )}
                          </div>
                          <p className="text-[var(--text-secondary)] text-[10px] mt-0.5 truncate">
                            {connection
                              ? `${connection.account_name ?? 'Connected'}${connection.last_synced_at ? ` · Last synced ${new Date(connection.last_synced_at).toLocaleString()}` : ''}`
                              : info.description
                            }
                          </p>
                        </div>
                      </div>

                      {connection && <div className="px-4 pb-3 text-xs text-neutral-600 dark:text-neutral-300">
                        {unavailable.includes(provider) ? 'Unable to check changes. Reopen Integrations to retry.' :
                          !review ? 'Checking changes…' : total ?
                          <dl>{Object.entries({'New contacts':review.summary.created,'Modified contacts':review.summary.modified,'Total to export':total}).map(([key,value])=>
                            <div className="flex justify-between" key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl> : 'No pending changes'}
                        {review?.warnings?.map((warning,i)=><p key={i}>{warning}</p>)}
                      </div>}
                      {/* Action Buttons */}
                      {info.available && (
                        <div className="px-4 pb-3 flex flex-wrap gap-1.5">
                          {!connection ? (
                            <button
                              onClick={() => void startOAuth(provider)}
                              disabled={demoMode || crmBusy}
                              className="btn-premium flex-1 rounded-xl bg-neutral-700 px-3 py-2 text-[11px] font-bold text-white hover:bg-neutral-600 disabled:opacity-40"
                            >
                              {isActingOnThis && crmAction === 'connect' ? (
                                <span className="flex items-center gap-1.5 justify-center">
                                  <Loader2 className="w-3 h-3 animate-spin" /> Connecting…
                                </span>
                              ) : (
                                <span className="flex items-center gap-1.5 justify-center">
                                  <ExternalLink className="w-3 h-3" /> Connect {info.label}
                                </span>
                              )}
                            </button>
                          ) : (
                            <>
                              {([
                                { action: 'import' as const, icon: ArrowDownToLine, label: 'Import' },
                                { action: 'export' as const, icon: ArrowUpFromLine, label: 'Export' },
                                { action: 'sync' as const, icon: Repeat2, label: 'Sync' },
                              ]).map(({ action, icon: Icon, label }) => (
                                <button
                                  key={action}
                                  data-guide={provider === 'hubspot' ? action : undefined}
                                  onClick={() => void runCrmAction(provider, action)}
                                  disabled={saving || crmBusy || (action === 'export' && !total) || (demoMode && provider !== 'hubspot')}
                                  className="btn-premium rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-[var(--text-secondary)] disabled:opacity-30 flex items-center gap-1 transition-colors hover:bg-[var(--input-bg)]/80"
                                  style={{ border: '1px solid var(--border-subtle)' }}
                                >
                                  {isActingOnThis && crmAction === action ? (
                                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                  ) : (
                                    <Icon className="w-2.5 h-2.5" />
                                  )}
                                  {action==='export' && total ? `Export ${total} ${total===1?'lead':'leads'}` : label}
                                </button>
                              ))}
                              <button
                                onClick={() => void runCrmAction(provider, 'disconnect')}
                                disabled={demoMode || crmBusy}
                                className="btn-premium rounded-lg px-2 py-1.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400 disabled:opacity-30 flex items-center gap-1 transition-colors hover:bg-rose-500/15"
                                style={{ border: '1px solid rgba(244,63,94,0.15)' }}
                              >
                                {isActingOnThis && crmAction === 'disconnect' ? (
                                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                ) : (
                                  <Unplug className="w-2.5 h-2.5" />
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      )}

                      {/* Last Sync Info */}
                      {lastRun && (
                        <div className="px-4 py-2 text-[10px] text-[var(--text-tertiary)] flex items-center gap-1.5"
                          style={{ borderTop: '1px solid var(--border-subtle)' }}>
                          {lastRun.status === 'success' ? (
                            <CheckCircle2 className="w-2.5 h-2.5 text-emerald-500/50" />
                          ) : (
                            <AlertCircle className="w-2.5 h-2.5 text-amber-500/50" />
                          )}
                          Last {lastRun.operation}: {lastRun.status} · {new Date(lastRun.started_at).toLocaleString()}
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </div>
              {!demoMode && <GmailIntegration organizationId={activeOrganization?.id} />}
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function ContactReview({ action }: { action: 'export' | 'sync' }) {
  const { setReviewAction, reviewContacts, runCrmAction, reviewProvider } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const name = CRM_PROVIDER_INFO[reviewProvider].label;
  const [review, setReview] = useState<ExportReview>();
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    setError('');
    reviewContacts(reviewProvider).then(
      value => { if (active) setReview(value); },
      reason => { if (active) setError(reason.message); },
    );
    return () => { active = false; };
  }, [reviewProvider, reviewContacts]);

  const summary = review?.summary;
  const empty = summary && !Object.values(summary).some(Boolean);
  return (
    <dialog ref={dialog} aria-label={`Update ${name}?`} onCancel={() => setReviewAction(null)}
      onKeyDown={event => event.stopPropagation()}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-neutral-300 bg-white p-6 text-neutral-900 backdrop:bg-black/60 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white">
      <h2 className="text-xl font-bold">Update {name}?</h2>
      <p className="mt-2 text-sm">{error || (review ? `Pending changes for ${review.account}` : 'Checking pending changes…')}</p>
      {summary && <dl className="my-4 divide-y divide-neutral-500/30 text-sm">
        {Object.entries({ 'Modified contacts': summary.modified, 'New contacts': summary.created,
          'Total to export': summary.modified + summary.created }).map(([label, count]) =>
          <div key={label} className="flex justify-between py-2"><dt>{label}</dt><dd>{count}</dd></div>)}
      </dl>}
      {empty && <p className="mt-3 text-sm">No pending changes.</p>}
      {action === 'sync' && <p className="mt-3 text-sm">Sync will also import {name} contacts after export.</p>}
      <div className="mt-6 flex justify-end gap-3 text-sm">
        <button onClick={() => setReviewAction(null)}>Cancel</button>
        <button disabled={!review || (empty && action === 'export')}
          className="rounded-xl bg-neutral-800 px-4 py-3 font-semibold text-white disabled:opacity-40 dark:bg-neutral-700"
          onClick={() => {
            if (!review) return;
            setReviewAction(null);
            void runCrmAction(reviewProvider, action, { revision: review.revision, provider: reviewProvider });
          }}>Confirm update</button>
      </div>
    </dialog>
  );
}
