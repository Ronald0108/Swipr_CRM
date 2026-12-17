'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { AppContext, AppProvider, useApp } from '../providers';
import Dashboard from '../(app)/dashboard/page';
import type { ActivityItem } from '../contexts/ActivityContext';
import type { CrmConnection, CrmSyncResult } from '../contexts/CrmContext';
import type { Lead } from '../data/leads';
import type { CallOutcome } from '../types/activity';
import { createDemoLeads } from '../data/demoLeads';
import { PracticeContext } from './PracticeContext';
import { Walkthrough } from './Walkthrough';
import './practice.css';

const storageKey = 'swipr.practice.dashboard.v1';
const connection: CrmConnection = {
  id: 'demo', provider: 'hubspot', portal_id: null, account_name: 'Demo HubSpot account',
  status: 'active', connected_at: '', last_synced_at: null,
};

interface Snapshot {
  mode: 'welcome' | 'guided' | 'free' | 'complete';
  leads: Lead[];
  index: number;
  activities: ActivityItem[];
  sent: string[];
  exported: Lead[];
  crmOpen: boolean;
  result: CrmSyncResult | null;
  callOpen: boolean;
  outcome: CallOutcome | null;
  notes: string;
}

function restore(): Snapshot | null {
  const raw = sessionStorage.getItem(storageKey);
  if (!raw) return null;
  const data: Snapshot = JSON.parse(raw);
  if (!data || !['welcome', 'guided', 'free', 'complete'].includes(data.mode) ||
      !Array.isArray(data.leads) || !Array.isArray(data.sent) || !Array.isArray(data.exported) ||
      !Number.isInteger(data.index) || data.index < 0 || data.index > data.leads.length) return null;
  data.activities = data.activities.map(item => ({ ...item, timestamp: new Date(item.timestamp) }));
  return data;
}

function PracticeDashboard() {
  const app = useApp();
  const { leads, setLeads, currentIndex, setCurrentIndex, activityLog, setActivityLog,
    showCrmModal, setShowCrmModal, showCallOutcomeModal, closeCallOutcomeModal, restorePracticeCall } = app;
  const [mode, setMode] = useState<Snapshot['mode']>('welcome');
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  const [exported, setExported] = useState<Lead[]>([]);
  const [result, setResult] = useState<CrmSyncResult | null>(null);
  const [busy, setBusy] = useState<'import' | 'export' | null>(null);
  const [outcome, select] = useState<CallOutcome | null>(null);
  const [notes, write] = useState('');
  const [generation, setGeneration] = useState(0);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    try {
      const saved = restore();
      if (saved) {
        setMode(saved.mode);
        setLeads(saved.leads);
        setCurrentIndex(saved.index);
        setActivityLog(saved.activities);
        setSent(saved.sent);
        setExported(saved.exported);
        setShowCrmModal(saved.crmOpen);
        setResult(saved.result);
        if (saved.callOpen && saved.leads[saved.index]) {
          restorePracticeCall(saved.leads[saved.index]);
          select(saved.outcome);
          write(saved.notes);
        }
      }
    } catch (error) {
      setStorageError(!(error instanceof SyntaxError));
    }
    setReady(true);
    return () => window.clearTimeout(timer.current);
  }, [setLeads, setCurrentIndex, setActivityLog, setShowCrmModal, restorePracticeCall]);

  useEffect(() => {
    if (ready && !showCallOutcomeModal) {
      select(null);
      write('');
    }
  }, [ready, showCallOutcomeModal]);

  useEffect(() => {
    if (!ready || storageError) return;
    const snapshot: Snapshot = {
      mode, leads, index: app.overlayInfo?.index === currentIndex ? currentIndex + 1 : currentIndex,
      activities: activityLog, sent, exported, crmOpen: showCrmModal, result,
      callOpen: showCallOutcomeModal, outcome, notes,
    };
    try { sessionStorage.setItem(storageKey, JSON.stringify(snapshot)); }
    catch { setStorageError(true); }
  }, [ready, storageError, mode, leads, currentIndex, app.overlayInfo, activityLog, sent, exported,
    showCrmModal, result, showCallOutcomeModal, outcome, notes]);

  function changeMode(next: 'guided' | 'free') {
    window.clearTimeout(timer.current);
    setBusy(null);
    app.setReviewAction(null);
    closeCallOutcomeModal();
    setShowCrmModal(false);
    app.setDetailActivityFilter('all');
    app.setLeadSearchQuery('');
    if (next === 'guided') {
      setLeads([]);
      setActivityLog([]);
      setSent([]);
      setExported([]);
      setResult(null);
    } else if (!leads.length) {
      setLeads(createDemoLeads());
    }
    if (next === 'guided' || app.isDone) setCurrentIndex(0);
    setGeneration(previous => previous + 1);
    setMode(next);
  }

  const baseline = exported.length ? exported : createDemoLeads();
  const pending = activityLog.filter(item => !sent.includes(item.id) && item.metadata?.origin !== 'call' &&
    item.metadata?.status !== 'initiated' && leads.some(lead => lead.id === item.leadId));
  const summary = {
    created: leads.filter(lead => !baseline.some(old => lead.id === old.id)).length,
    modified: leads.filter(lead => {
      const old = baseline.find(item => item.id === lead.id);
      return old && (['name','company','title','phone','email','notes','location'] as const)
        .some(field => lead[field] && lead[field] !== old[field]);
    }).length,
    calls: pending.filter(item => item.action === 'call').length,
    other: pending.filter(item => item.action !== 'call').length,
  };
  const simulate: typeof app.runCrmAction = async (provider, action, approval) => {
    if (action === 'export' && !approval) {
      app.setReviewAction('export');
      return;
    }
    if (provider !== 'hubspot' || busy || (action !== 'import' && action !== 'export')) return;
    setBusy(action);
    setResult(null);
    timer.current = window.setTimeout(() => {
      const importing = action === 'import';
      const incoming = importing ? (exported.length ? exported : createDemoLeads()) : leads;
      const existing = importing ? leads : (exported.length ? exported : createDemoLeads());
      const additions = incoming.filter(item => !existing.some(other => other.id === item.id));
      const merged = [...existing.map(item => incoming.find(other => other.id === item.id) ?? item), ...additions];
      if (importing) {
        setLeads(merged);
        setCurrentIndex(0);
      } else {
        setExported(merged);
      }
      if (!importing) setSent(ids => Array.from(new Set([...ids, ...pending.map(item => item.id)])));
      setResult({ created: additions.length, updated: importing ? incoming.length - additions.length : summary.modified,
        ...(!importing && { sent: pending.length, remaining: 0 }), skipped: 0, failed: 0, errors: [] });
      setBusy(null);
    }, 650);
  };

  if (!ready) return null;
  const guided = mode === 'guided';
  const practice = {
    guided, sent, notes, outcome, select, write,
    send: (id: string) => setSent(ids => ids.includes(id) ? ids : [...ids, id]),
    exit: () => changeMode('free'),
  };
  const value: typeof app = {
    ...app,
    crmBusy: !!busy, crmAction: busy, crmActionProvider: busy ? 'hubspot' : null,
    crmConnection: connection, connections: [connection], crmResult: result,
    getConnection: provider => provider === 'hubspot' ? connection : null,
    reviewHubSpot: async () => ({ revision: 'practice', account: 'Demo HubSpot account', summary }),
    runCrmAction: simulate, runHubSpotAction: action => simulate('hubspot', action),
    setShowCrmModal: open => {
      if (busy) return;
      setShowCrmModal(open);
      if (!open && guided && exported.length) setMode('complete');
    },
    handleDeleteCurrentLead: async () => {
      setLeads(leads.filter((_, index) => index !== currentIndex));
      setCurrentIndex(Math.max(0, Math.min(currentIndex, leads.length - 2)));
    },
    deleteAllLeads: async () => {
      setLeads([]);
      setActivityLog([]);
      setCurrentIndex(0);
      return leads.length;
    },
  };

  return (
    <AppContext.Provider value={value}>
      <PracticeContext.Provider value={practice}>
        <div className="practice-dashboard">
          <Dashboard key={generation} />
          {storageError && <p role="alert">Tab storage unavailable. Refreshing will reset the demo.</p>}
          <Walkthrough mode={mode} start={() => changeMode('guided')} exported={exported} />
        </div>
      </PracticeContext.Provider>
    </AppContext.Provider>
  );
}

export default function DemoPage() {
  return (
    <Suspense fallback={null}>
      <AppProvider demoMode><PracticeDashboard /></AppProvider>
    </Suspense>
  );
}
