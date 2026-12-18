'use client';

import { useState } from 'react';
import {
  ArrowUp, Undo2,
  ArrowLeft,
  ArrowRight,
  Check,
  History,
  Mail,
  MessageSquareText,
  Phone,
  Plus,
  Search,
  SkipForward,
  Voicemail,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useApp } from '@/app/providers';
import type { Lead } from '@/app/data/leads';
import type { SwipeAction } from '@/app/components/LeadCard';
import { LeadCardHero } from './LeadCardHero';
import { SettingsMenu } from './SettingsMenu';
import { KeyboardLegend } from './KeyboardLegend';

type EditableLeadField = 'name' | 'company' | 'title' | 'phone' | 'email' | 'location' | 'notes';

function InlineEdit({
  value,
  field,
  lead,
  onSave,
  className = '',
  multiline = false,
  emptyLabel = 'Add details',
}: {
  value: string;
  field: EditableLeadField;
  lead: Lead;
  onSave: (leadId: string, field: EditableLeadField, value: string) => void;
  className?: string;
  multiline?: boolean;
  emptyLabel?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  const commit = () => {
    const nextValue = draft.trim();
    if (nextValue !== value) onSave(lead.id, field, nextValue);
    setEditing(false);
  };

  if (editing) {
    const sharedClassName =
      'w-full rounded-xl border border-neutral-300 bg-white/95 px-3 py-2 text-[#20241a] dark:border-neutral-800 dark:bg-black dark:text-white';

    if (multiline) {
      return (
        <textarea
          autoFocus
          rows={3}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') {
              setDraft(value);
              setEditing(false);
            }
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              commit();
            }
          }}
          className={`${sharedClassName} resize-none ${className}`}
        />
      );
    }

    return (
      <input
        data-guide={field}
        aria-label={field === 'title' ? 'Position' : undefined}
        autoFocus
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape') {
            setDraft(value);
            setEditing(false);
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          }
        }}
        className={`${sharedClassName} ${className}`}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
      className={`rounded-md text-left transition-colors hover:bg-black/5 dark:hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
      data-guide={field}
      title="Click to edit"
    >
      {value || emptyLabel}
    </button>
  );
}

const neutralActionColors = 'text-[#5f5d50] hover:bg-[#f2f0e8] hover:text-[#2f3918] dark:text-white dark:hover:bg-neutral-900 dark:hover:text-white';

function IconAction({
  label,
  icon,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.97 }}
      onClick={onClick}
      className={`flex min-w-[76px] flex-col items-center gap-2 rounded-2xl px-3 py-3 text-xs font-semibold transition-colors ${neutralActionColors}`}
      aria-label={label}
    >
      <span className="grid h-8 w-8 place-items-center rounded-full bg-[#f0eee4] dark:bg-neutral-900">
        {icon}
      </span>
      {label}
    </motion.button>
  );
}

const STATUS_ACTIONS: Array<{
  action: SwipeAction;
  label: string;
  icon: React.ReactNode;
  tone: string;
}> = [
  { action: 'connected', label: 'Connected', icon: <Check className="h-4 w-4" />, tone: neutralActionColors },
  { action: 'voicemail', label: 'Voicemail', icon: <Voicemail className="h-4 w-4" />, tone: 'bg-[#e5e5e5] dark:bg-neutral-900 text-[#404040] dark:text-white' },
  { action: 'next', label: 'Skip', icon: <SkipForward className="h-4 w-4" />, tone: 'bg-[#e5e5e5] dark:bg-neutral-900 text-[#404040] dark:text-white' },
  { action: 'lost', label: 'Lost', icon: <X className="h-4 w-4" />, tone: 'bg-[#e5e5e5] dark:bg-neutral-900 text-[#404040] dark:text-white' },
];

export function NewDashboardView({ demoMode, onPracticeHistory }: {
  onPracticeHistory?: () => void;
  demoMode: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const {
    leads, canUndo, undoLast, clearUndo,
    currentLead,
    currentIndex,
    setCurrentIndex,
    currentLeadIdRef,
    isDone,
    fetchLeads,
    statsCount,
    setStatsCount,
    setActivityLog,
    addActivity,
    handleLeadEdit,
    handleCreateLead,
    creatingLead,
    promptLeadCall,
    promptLeadEmail,
    setShowNotesModal,
    setShowCrmModal,
    setCrmError,
    openLeadHistory,
    triggerSwipeAction,
    navigatePrev,
    navigateNext,
    jumpToFirstLead,
    leadSearchQuery,
    setLeadSearchQuery,
    jumpToLeadSearch,
    leadSearchMatchCount,
    getLeadStatusLabel,
  } = useApp();

  const [navigation, setNavigation] = useState({ index: currentIndex, direction: 1 });
  if (navigation.index !== currentIndex) {
    setNavigation({ index: currentIndex, direction: currentIndex > navigation.index ? 1 : -1 });
  }

  const openIntegrations = () => {
    setShowCrmModal(true);
    setCrmError('');
  };

  const runStatusAction = (action: SwipeAction) => {
    triggerSwipeAction(action, addActivity);
  };

  const undoButton = (
    <button type="button" title="Undo last action (⌘Z / Ctrl+Z)" aria-label="Undo last action"
      disabled={!canUndo} onClick={() => void undoLast()}
      className="inline-flex h-11 items-center gap-2 rounded-xl border border-neutral-400 bg-neutral-200 px-3 text-sm text-neutral-800 hover:bg-neutral-300 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800">
      <Undo2 className="size-4" />{isDone && 'Undo'}
    </button>
  );
  const nextLead = leads[currentIndex + 1];

  if (isDone || !currentLead) {
    return (
      <div className="new-dashboard min-h-screen">
        <NewDashboardHeader
          searchValue={leadSearchQuery}
          matchCount={leadSearchMatchCount}
          onSearchChange={setLeadSearchQuery}
          onSearchSubmit={() => jumpToLeadSearch(1)}
          onCreate={() => void handleCreateLead()}
          creating={creatingLead}
        />
        <main className="grid min-h-[calc(100vh-76px)] place-items-center px-6 py-16">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-lg rounded-[32px] border border-[#dbd8cd] dark:border-neutral-800 bg-white dark:bg-black p-10 text-center shadow-[0_24px_80px_rgba(54,50,38,0.10)]"
          >
            <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-full bg-[#e5e5e5] dark:bg-neutral-900 text-[#404040] dark:text-white">
              <Check className="h-7 w-7" />
            </div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.22em] text-[#7b7b68] dark:text-white">Queue complete</p>
            <h2 className="text-3xl font-bold tracking-[-0.04em] text-[#24271f] dark:text-white">Every lead has been reviewed.</h2>
            <p className="mt-3 text-sm leading-6 text-[#737164] dark:text-white">
              {statsCount.connected} connected · {statsCount.voicemail} voicemails · {statsCount.lost} lost
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              {undoButton}
              <button
                data-guide="update"
                type="button"
                onClick={openIntegrations}
                className="rounded-2xl bg-neutral-200 px-4 py-3 text-sm font-bold text-neutral-900 transition-colors hover:bg-neutral-300 dark:bg-neutral-800 dark:text-white dark:hover:bg-neutral-700"
              >
                Update CRM
              </button>
              <button
                type="button"
                onClick={() => {
                  clearUndo();
                  setCurrentIndex(0);
                  currentLeadIdRef.current = leads[0]?.id ?? null;
                  void fetchLeads('reset');
                  setStatsCount({ connected: 0, lost: 0, voicemail: 0, next: 0 });
                  setActivityLog([]);
                }}
                className="rounded-2xl bg-[#404040] px-4 py-3 text-sm font-bold text-white shadow-sm"
              >
                Start again
              </button>
            </div>
          </motion.div>
        </main>
      </div>
    );
  }

  const statusLabel = getLeadStatusLabel(currentLead);
  const initials = currentLead.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || currentLead.company.slice(0, 2).toUpperCase() || 'SL';

  return (
    <div className="new-dashboard min-h-screen text-[#25271f] dark:text-white">
      <NewDashboardHeader
        searchValue={leadSearchQuery}
        matchCount={leadSearchMatchCount}
        onSearchChange={setLeadSearchQuery}
        onSearchSubmit={() => jumpToLeadSearch(1)}
        onCreate={() => void handleCreateLead()}
        creating={creatingLead}
      />
      <KeyboardLegend orientation="vertical" variant="new" />

      <div className="relative">
        <div className="flex justify-end gap-2 px-4 pt-4 sm:px-6 min-[1320px]:absolute min-[1320px]:right-6 min-[1320px]:top-10 min-[1320px]:p-0">
          {undoButton}
          <button
            type="button"
            aria-label="Back to first lead"
            title="Back to first lead"
            onClick={() => {
              jumpToFirstLead();
              window.scrollTo({ top: 0, behavior: reducedMotion ? 'instant' : 'smooth' });
            }}
            className="grid h-11 w-11 place-items-center rounded-xl border border-neutral-300 bg-neutral-100 text-neutral-700 transition-colors hover:bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <ArrowUp aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
      </div>

      <main className="mx-auto w-full max-w-[1180px] px-4 pb-28 pt-3 sm:px-6 lg:px-8 min-[1320px]:pt-10">
        <div className="relative overflow-hidden rounded-[30px]">
        <AnimatePresence initial={false} mode="popLayout" custom={navigation.direction}>
        <motion.article
          key={currentLead.id}
          custom={navigation.direction}
          variants={{
            enter: (direction: number) => ({ y: reducedMotion ? 0 : `${direction * 100}%` }),
            center: { y: 0 },
            exit: (direction: number) => ({ y: reducedMotion ? 0 : `${direction * -100}%` }),
          }}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: reducedMotion ? 0 : 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-hidden rounded-[30px] border border-[#d8d6cb] dark:border-neutral-700 bg-white dark:bg-neutral-800 shadow-[0_22px_70px_rgba(58,52,40,0.11)]"
        >
          <LeadCardHero
            initials={initials}
            source={currentLead.source || 'Swipr lead'}
            status={statusLabel === 'None' ? 'Ready to contact' : statusLabel}
            location={currentLead.location}
            timezone={currentLead.timezone}
            callAttempts={currentLead.callAttempts}
            name={<InlineEdit
                    value={currentLead.name}
                    field="name"
                    lead={currentLead}
                    onSave={handleLeadEdit}
                    emptyLabel="Lead Name"
                    className="block text-sm font-bold text-white hover:bg-white/10 dark:hover:bg-black"
                  />}
            company={<InlineEdit
                value={currentLead.company}
                field="company"
                lead={currentLead}
                onSave={handleLeadEdit}
                emptyLabel="Insert Company"
                className="block max-w-full text-4xl font-bold leading-[1.02] tracking-[-0.05em] text-white hover:bg-white/10 dark:hover:bg-black sm:text-5xl"
              />}
            position={<InlineEdit
                value={currentLead.title}
                field="title"
                lead={currentLead}
                onSave={handleLeadEdit}
                emptyLabel="Position"
                className="mt-3 block text-base font-medium text-white/82 hover:bg-white/10 dark:hover:bg-black sm:text-lg"
              />}
          />

          <section className="grid gap-0 lg:grid-cols-[1fr_360px]">
            <div className="border-b border-[#e3e0d6] dark:border-neutral-800 p-6 lg:border-b-0 lg:border-r sm:p-8">
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-[#8c897b] dark:text-white">Phone</p>
                  <InlineEdit
                    value={currentLead.phone}
                    field="phone"
                    lead={currentLead}
                    onSave={handleLeadEdit}
                    className="text-sm font-bold text-[#34372d] dark:text-white"
                  />
                </div>
                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-[#8c897b] dark:text-white">Email</p>
                  <InlineEdit
                    value={currentLead.email}
                    field="email"
                    lead={currentLead}
                    onSave={handleLeadEdit}
                    className="max-w-full truncate text-sm font-bold text-[#34372d] dark:text-white"
                  />
                </div>
              </div>
              <div className="mt-6">
                <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-[#8c897b] dark:text-white">Conversation notes</p>
                <InlineEdit
                  value={currentLead.notes}
                  field="notes"
                  lead={currentLead}
                  onSave={handleLeadEdit}
                  multiline
                  className="block w-full text-sm leading-6 text-[#676559] dark:text-white"
                />
              </div>
              <div className="mt-6 flex flex-wrap gap-2">
                {currentLead.tags.length > 0 ? currentLead.tags.map((tag) => (
                  <span key={tag} className="rounded-full bg-[#e5e5e5] dark:bg-neutral-900 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.12em] text-[#404040] dark:text-white">
                    {tag}
                  </span>
                )) : (
                  <span className="text-xs text-[#989486] dark:text-white">No tags added</span>
                )}
              </div>
            </div>

            <div className="flex flex-col justify-between p-5 sm:p-6">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#8c897b] dark:text-white">Quick actions</p>
                <div className="mt-3 grid grid-cols-4 gap-1">
                  <IconAction label="Call" icon={<Phone className="h-4 w-4" />} onClick={() => promptLeadCall(currentLead, { demoMode })} />
                  <IconAction label="Email" icon={<Mail className="h-4 w-4" />} onClick={() => promptLeadEmail(currentLead)} />
                  <IconAction label="Notes" icon={<MessageSquareText className="h-4 w-4" />} onClick={() => setShowNotesModal(true)} />
                  <IconAction label="History" icon={<History className="h-4 w-4" />} onClick={onPracticeHistory ?? (() => openLeadHistory(currentLead.id))} />
                </div>
              </div>
              <div className="mt-5 border-t border-[#e5e2d8] dark:border-neutral-800 pt-5">
                <p className="mb-3 text-[10px] font-black uppercase tracking-[0.2em] text-[#8c897b] dark:text-white">Log outcome</p>
                <div className="grid grid-cols-2 gap-2">
                  {STATUS_ACTIONS.map((item) => (
                    <button
                      type="button"
                      data-guide={item.action} key={item.action}
                      onClick={() => runStatusAction(item.action)}
                      className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold transition hover:-translate-y-0.5 ${item.tone}`}
                    >
                      {item.icon}
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <footer className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-4 border-t border-[#e5e2d8] px-5 py-4 dark:border-neutral-800 sm:grid-cols-[1fr_minmax(0,13rem)_1fr] sm:gap-x-4 sm:px-8">
            <button
              type="button"
              data-guide="previous" onClick={navigatePrev}
              disabled={currentIndex === 0}
              className="inline-flex items-center gap-2 justify-self-start rounded-full px-3 py-2 text-xs font-bold text-[#6d6b5f] dark:text-white transition-colors hover:bg-[#f3f1e9] dark:hover:bg-neutral-900 disabled:opacity-30"
            >
              <ArrowLeft className="h-4 w-4" />
              Previous
            </button>
            <div className="col-span-2 row-start-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e9e7df] dark:bg-neutral-900 sm:col-span-1 sm:col-start-2 sm:row-start-1">
              <motion.div
                className="h-full rounded-full bg-white"
                animate={{ width: `${((currentIndex + 1) / leads.length) * 100}%` }}
              />
            </div>
            <button
              type="button"
              data-guide="forward" onClick={navigateNext}
              disabled={!nextLead}
              className="group inline-flex min-w-0 items-center gap-2 justify-self-end rounded-xl text-xs font-bold text-[#6d6b5f] dark:text-white disabled:opacity-30"
            >
              {nextLead && (
                <span className="flex min-w-0 max-w-48 items-center gap-2 rounded-xl border border-[#e5e2d8] bg-white px-2 py-1.5 text-left transition-colors group-hover:bg-[#f3f1e9] dark:border-neutral-700 dark:bg-neutral-800 dark:group-hover:bg-neutral-900">
                  <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-[#eeece5] text-[#33362b] dark:bg-neutral-900 dark:text-white">
                    {(nextLead.name[0] || nextLead.company[0] || '?').toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[#33362b] dark:text-white">{nextLead.name || 'Unnamed lead'}</span>
                    <span className="block truncate text-[10px] font-medium text-[#6d6b5f] dark:text-neutral-300">{nextLead.company || 'No company'} · {nextLead.title || 'No title'}</span>
                  </span>
                </span>
              )}
              <span className="inline-flex shrink-0 items-center gap-2 rounded-full px-2 py-2 transition-colors group-enabled:group-hover:bg-[#f3f1e9] dark:group-enabled:group-hover:bg-neutral-900 sm:px-3">
                Next
                <ArrowRight className="h-4 w-4" />
              </span>
            </button>
          </footer>
        </motion.article>
        </AnimatePresence>
        </div>

      </main>
    </div>
  );
}

function NewDashboardHeader({
  searchValue,
  matchCount,
  onSearchChange,
  onSearchSubmit,
  onCreate,
  creating,
}: {
  searchValue: string;
  matchCount: number;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onCreate: () => void;
  creating: boolean;
}) {
  return (
    <motion.header
      className="sticky top-0 z-40 border-b border-[#e4e1d8] dark:border-neutral-800 bg-[#f7f5ef]/92 dark:bg-black backdrop-blur-xl"
    >
      <div className="mx-auto flex h-[76px] max-w-[1500px] items-center gap-3 px-4 sm:px-6">
        <div className="flex flex-none items-center gap-2.5">
          <img src="/images/logo_transparent.png" alt="Swipr" className="h-9 w-9 rounded-full object-cover" />
          <span className="hidden text-lg font-black tracking-[-0.04em] text-[#1e211b] dark:text-white sm:block">Swipr</span>
        </div>

        <div className="relative ml-1 min-w-0 flex-1 sm:ml-5 sm:max-w-md">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#777568] dark:text-white" />
          <input
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onSearchSubmit();
            }}
            placeholder="Search leads"
            className="h-11 w-full rounded-full border border-[#d7d4ca] dark:border-neutral-800 bg-white dark:bg-black pl-11 pr-12 text-sm text-[#2e3128] dark:text-white placeholder:text-[#99968b] dark:placeholder:text-white focus:outline-none"
          />
          {searchValue && (
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold text-[#737064] dark:text-white">{matchCount}</span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onCreate}
            disabled={creating}
            aria-label="New lead"
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-neutral-200 px-3.5 text-sm font-bold text-neutral-900 shadow-none disabled:opacity-50 sm:px-5 dark:bg-neutral-800 dark:text-white"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">{creating ? 'Adding…' : 'New lead'}</span>
          </button>
          <SettingsMenu />
        </div>
      </div>

    </motion.header>
  );
}
