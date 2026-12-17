'use client';

import { useState, useRef, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, ChevronRight, Crown, Download, LogOut, Moon, RefreshCw, Trash2, Upload, User, Webhook, X, CheckCircle } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useApp } from '@/app/providers';
import { TeamSettings } from './TeamSettings';

type SettingsPanel = 'account' | 'upgrade' | null;

export function SettingsMenu() {
  const {
    deleteAllLeads, handleLogout, leads, session, demoMode,
    setShowCrmModal, setCrmError, loadCrmStatus,
    setShowImportModal, setImportError, setImportSuccess,
  } = useApp();
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<SettingsPanel>(null);
  const [teamOpen, setTeamOpen] = useState(false);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const [showDeleteAllConfirm, setShowDeleteAllConfirm] = useState(false);
  const [deletingAllLeads, setDeletingAllLeads] = useState(false);
  const [deleteAllError, setDeleteAllError] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const teamDialogRef = useRef<HTMLDialogElement>(null);
  const panelTitleId = useId();
  const teamTitleId = useId();
  const isAccountPanel = panel === 'account';

  useEffect(() => {
    setPortalContainer(document.body);
  }, []);

  useEffect(() => {
    const dialog = teamDialogRef.current;
    if (teamOpen && dialog && !dialog.open) dialog.showModal();
  }, [teamOpen]);

  // Close menu on click outside
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const userEmail = demoMode ? 'practice@example.com' : session?.user?.email ?? '';
  const userInitial = userEmail ? userEmail[0].toUpperCase() : 'U';

  const workspaceActions = [
    {
      label: 'Integrations',
      Icon: RefreshCw,
      open: () => {
        setCrmError('');
        setShowCrmModal(true);
        void loadCrmStatus();
      },
    },
    {
      label: 'Import leads',
      Icon: Upload,
      open: () => {
        setImportError('');
        setImportSuccess('');
        setShowImportModal(true);
      },
    },
    {
      label: 'Export leads',
      Icon: Download,
      open: () => window.dispatchEvent(new CustomEvent('openExportModal')),
    },
  ];

  return (
    <div className="dashboard-settings relative" ref={menuRef}>
      {/* Avatar Button */}
      <button
        ref={settingsButtonRef}
        type="button"
        aria-label="Settings"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="h-8 w-8 rounded-full border border-[#d7d4ca] dark:border-neutral-800 bg-white dark:bg-black text-neutral-700 dark:text-white flex items-center justify-center transition-all hover:ring-2 hover:ring-neutral-500/20"
        style={{
          boxShadow: '0 2px 8px rgba(54,50,38,0.12)',
        }}
      >
        <span className="text-xs font-bold">{userInitial}</span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
            className="absolute right-0 top-11 z-50 w-60 overflow-hidden rounded-2xl p-1.5"
            style={{
              background: 'var(--settings-menu-bg, #ffffff)',
              border: '1px solid var(--settings-menu-border, #e4e1d8)',
              boxShadow: '0 20px 40px rgba(54,50,38,0.14)',
              backdropFilter: 'blur(40px)',
            }}
          >
            {/* User Info */}
            <div className="px-3 py-2.5 mb-1">
              <p className="text-[#24271f] dark:text-white text-xs font-semibold truncate">{userEmail || 'Signed in'}</p>
              <p className="text-[#7b7b68] dark:text-white text-[10px] mt-0.5">Swipr Account</p>
            </div>

            <div className="h-px mx-2 mb-1" style={{ background: 'var(--border-subtle)' }} />

            <button
              type="button"
              data-guide="account"
              onClick={() => { setPanel('account'); setOpen(false); }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-[#5f5d54] dark:text-white transition-colors hover:bg-[#f5f4ee] dark:hover:bg-neutral-900"
            >
              <User className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              Account Settings
            </button>

            <button
              type="button"
              disabled={demoMode}
              onClick={() => { setTeamOpen(true); setOpen(false); }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-[#5f5d54] dark:text-white transition-colors hover:bg-[#f5f4ee] dark:hover:bg-neutral-900"
            >
              <Webhook className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              Team Settings
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={isDark}
              onClick={() => setTheme(isDark ? 'light' : 'dark')}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-[#5f5d54] transition-colors hover:bg-[#f5f4ee] dark:text-white dark:hover:bg-neutral-800"
            >
              <Moon aria-hidden="true" className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              Dark mode
              <span aria-hidden="true" className={`ml-auto flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${isDark ? 'bg-neutral-600' : 'bg-neutral-400'}`}>
                <span className={`size-3 rounded-full bg-white transition-transform ${isDark ? 'translate-x-3' : ''}`} />
              </span>
            </button>

            <button
              type="button"
              onClick={() => { setPanel('upgrade'); setOpen(false); }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-[#5f5d54] dark:text-white transition-colors hover:bg-[#f5f4ee] dark:hover:bg-neutral-900"
            >
              <Crown className="h-3.5 w-3.5 text-amber-500" />
              Upgrade Plan
            </button>

            <div className="h-px mx-2 my-1" style={{ background: 'var(--border-subtle)' }} />

            <button
              type="button"
              onClick={() => demoMode ? window.location.assign('/') : void handleLogout()}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-rose-300/70 transition-colors hover:bg-rose-500/[0.08]"
            >
              <LogOut className="h-3.5 w-3.5 text-rose-400/60" />
              {demoMode ? 'Exit demo' : 'Sign Out'}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {teamOpen && (
        <dialog
          ref={teamDialogRef}
          aria-labelledby={teamTitleId}
          onClose={() => {
            setTeamOpen(false);
            settingsButtonRef.current?.focus();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) teamDialogRef.current?.close();
          }}
          onKeyDown={(event) => event.stopPropagation()}
          className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-3xl border border-neutral-800 bg-neutral-950 p-0 text-white shadow-2xl backdrop:bg-black/60"
        >
          <div className="flex max-h-[85dvh] flex-col">
            <header className="flex shrink-0 items-start justify-between gap-4 border-b border-neutral-800 px-4 py-4 sm:px-6">
              <div>
                <h2 id={teamTitleId} className="text-lg font-semibold">Contact support</h2>
              </div>
              <button
                type="button"
                aria-label="Close contact support"
                onClick={() => teamDialogRef.current?.close()}
                className="grid size-9 shrink-0 place-items-center rounded-lg text-neutral-300 hover:bg-neutral-800"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </header>
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              <TeamSettings embedded />
            </div>
          </div>
        </dialog>
      )}

      {/* Settings Panel Modal */}
      {portalContainer && createPortal(<AnimatePresence>
        {panel && (
          <motion.div
            className="dashboard-settings fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPanel(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby={panelTitleId}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              onClick={(event) => event.stopPropagation()}
              className={`max-h-full w-full rounded-3xl ${isAccountPanel
                ? 'flex max-w-3xl flex-col overflow-hidden border border-stone-200 bg-[#fcfaf6] text-stone-900 shadow-2xl [&_:focus-visible]:outline-stone-500 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-100'
                : 'max-w-md overflow-y-auto p-6'}`}
              style={isAccountPanel ? undefined : {
                background: 'var(--panel-bg)',
                border: '1px solid var(--glass-border)',
                boxShadow: 'var(--shadow-modal)',
                backdropFilter: 'blur(40px)',
              }}
            >
              <div className={`flex shrink-0 items-center justify-between gap-4 ${isAccountPanel
                ? 'border-b border-stone-200 px-4 py-4 sm:px-6 dark:border-stone-800'
                : ''}`}>
                {isAccountPanel ? (
                  <div className="flex items-center gap-3">
                    <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-900/15 bg-amber-100/70 text-amber-900 dark:border-amber-200/20 dark:bg-amber-200/10 dark:text-amber-200">
                      <User aria-hidden="true" className="h-5 w-5" />
                    </div>
                    <h2 id={panelTitleId} className="text-lg font-semibold tracking-tight">Account Settings</h2>
                  </div>
                ) : (
                  <div>
                    <p className="text-[var(--text-tertiary)] text-[10px] font-bold uppercase tracking-[0.15em]">Settings</p>
                    <h2 id={panelTitleId} className="mt-1.5 text-xl font-bold text-[var(--text-primary)] tracking-tight">Upgrade Plan</h2>
                  </div>
                )}
                <button
                  type="button"
                  aria-label={isAccountPanel ? 'Close Account Settings' : 'Close Upgrade Plan'}
                  onClick={() => setPanel(null)}
                  className={`flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors ${isAccountPanel
                    ? 'text-stone-600 hover:bg-stone-200 dark:text-stone-300 dark:hover:bg-stone-800'
                    : 'text-[var(--text-tertiary)] hover:bg-[var(--input-bg)]'}`}
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>

              {isAccountPanel ? (
                <div className="grid min-h-0 grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2 sm:p-6">
                  <section className="flex min-w-0 flex-col gap-4 rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                    <h3 className="text-sm font-semibold">Profile</h3>
                    <label className="space-y-1.5 text-sm font-medium text-stone-700 dark:text-stone-200">
                      <span className="block">Display Name</span>
                      <input type="text" defaultValue="John Doe" className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100" />
                    </label>
                    <label className="space-y-1.5 text-sm font-medium text-stone-700 dark:text-stone-200">
                      <span className="block">Email Address</span>
                      <input type="email" defaultValue={userEmail} disabled className="w-full cursor-not-allowed rounded-xl border border-stone-200 bg-stone-100 px-3 py-2 text-sm text-stone-600 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-400" />
                    </label>
                    <button
                      type="button"
                      onClick={() => setPanel(null)}
                      className="self-end rounded-xl bg-stone-800 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-stone-700 dark:bg-stone-200 dark:text-stone-900 dark:hover:bg-white"
                    >
                      Save Changes
                    </button>
                  </section>

                  <section className="min-w-0 space-y-3 rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                    <h3 className="text-sm font-semibold">Workspace tools</h3>
                    {workspaceActions.map(({ label, Icon, open: openAction }) => (
                      <button
                        key={label}
                        data-guide={label === 'Integrations' ? 'integrations' : undefined}
                        type="button"
                        onClick={() => {
                          setPanel(null);
                          openAction();
                        }}
                        className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-stone-200 bg-stone-50 px-3 text-left text-sm font-medium text-stone-800 transition-colors hover:bg-stone-100 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-100 dark:hover:bg-stone-800"
                      >
                        <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-stone-500 dark:text-stone-400" />
                        <span className="flex-1">{label}</span>
                        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-stone-500 dark:text-stone-400" />
                      </button>
                    ))}
                  </section>

                  <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-900/15 bg-white p-4 sm:col-span-2 dark:border-rose-500/20 dark:bg-stone-900">
                    <div className="flex items-start gap-3">
                      <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-rose-700 dark:text-rose-400" />
                      <div>
                        <h3 className="text-sm font-semibold">Delete all leads</h3>
                        <p className="mt-1 text-xs leading-relaxed text-stone-600 dark:text-stone-400">
                          Permanently remove all {leads.length} leads from the active account. This cannot be undone.
                        </p>
                        {deleteAllError && <p role="alert" className="mt-2 text-xs text-rose-700 dark:text-rose-300">{deleteAllError}</p>}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setDeleteAllError(''); setShowDeleteAllConfirm(true); }}
                      disabled={deletingAllLeads || leads.length === 0}
                      className="inline-flex items-center gap-2 rounded-xl border border-rose-700/25 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                      Delete all leads
                    </button>
                  </section>
                </div>
              ) : (
                <div className="mt-6 space-y-4">
                  <div className="rounded-2xl p-5" style={{ background: 'var(--input-bg)', border: '1px solid var(--border-default)' }}>
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-[var(--text-primary)] font-bold text-lg">Pro Tier</span>
                      <span className="text-neutral-500 font-black text-xl">$49<span className="text-[var(--text-tertiary)] text-sm font-semibold">/mo</span></span>
                    </div>
                    <ul className="space-y-3 mb-6">
                      {['Unlimited Lead Storage', 'Advanced CRM Integrations', 'Custom AI Scoring', 'Priority Support'].map(feat => (
                        <li key={feat} className="flex items-center gap-2 text-sm text-[var(--text-secondary)] font-medium">
                          <CheckCircle className="w-4 h-4 text-emerald-500" />
                          {feat}
                        </li>
                      ))}
                    </ul>
                    <button className="w-full btn-premium py-3 rounded-xl text-sm font-bold text-white shadow-lg transition-all hover:scale-[1.02] active:scale-[0.98]" style={{ background: '#404040' }}>
                      Subscribe via Stripe
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>, portalContainer)}

      {portalContainer && createPortal(<AnimatePresence>
        {showDeleteAllConfirm && (
          <motion.div
            className="dashboard-settings fixed inset-0 z-[60] flex items-center justify-center p-4"
            style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(5px)' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => { if (!deletingAllLeads) setShowDeleteAllConfirm(false); }}
          >
            <motion.div
              className="max-h-full w-full max-w-sm overflow-y-auto rounded-3xl p-6"
              style={{ background: 'var(--panel-bg)', border: '1px solid rgba(244,63,94,0.25)', boxShadow: 'var(--shadow-modal)' }}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0 text-rose-400" />
                <div>
                  <h3 className="text-lg font-bold text-[var(--text-primary)]">Delete every lead?</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                    This will permanently delete all {leads.length} leads from this account. This cannot be undone.
                  </p>
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowDeleteAllConfirm(false)}
                  disabled={deletingAllLeads}
                  className="rounded-xl px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--input-bg)] disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeletingAllLeads(true);
                    setDeleteAllError('');
                    void deleteAllLeads()
                      .then(() => { setShowDeleteAllConfirm(false); })
                      .catch((error: unknown) => {
                        setDeleteAllError(error instanceof Error ? error.message : 'Failed to delete leads.');
                      })
                      .finally(() => setDeletingAllLeads(false));
                  }}
                  disabled={deletingAllLeads}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deletingAllLeads ? 'Deleting...' : 'Delete everything'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>, portalContainer)}
    </div>
  );
}
