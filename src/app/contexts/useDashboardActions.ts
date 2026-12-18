import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { AppContextType } from '../providers';
import type { Lead } from '../data/leads';
import type { ActivityItem } from './ActivityContext';
import type { CallOutcome } from '../types/activity';
import { fetchRecentActivities } from '../services/activityService';

type Kind = 'edit' | 'notes' | 'next' | 'connected' | 'lost' | 'voicemail';
type Undo = { scope: string; token: string; lead: Lead; field?: keyof Lead; log: ActivityItem[]; kind: Kind };
const outcomes: Record<CallOutcome, Kind> = {
  connected: 'connected',
  voicemail: 'voicemail',
  busy: 'next',
  no_answer: 'next',
  declined: 'lost',
  wrong_number: 'lost',
};

export function useDashboardActions(app: AppContextType) {
  const [last, setLast] = useState<Undo>();
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const workspace = app.activeOrganization?.id;
  const scope = app.demoMode ? 'practice' : workspace + ':' + app.session?.user.id;
  const active = useRef(scope);
  active.current = scope;
  const undo = last?.scope === scope && app.leads.some((l) => l.id === last.lead.id) ? last : undefined;
  const busy = saving || !!app.overlayInfo || app.crmBusy;

  const wasBusy = useRef(false);
  useEffect(() => {
    const finished = wasBusy.current && !app.crmBusy;
    wasBusy.current = app.crmBusy;
    if (!finished || !undo || app.demoMode) return;
    void supabase.rpc('can_undo', { undo_token: undo.token }).then(({ data, error }) => {
      if (error) console.error(error);
      if (!data) setLast((previous) => (previous?.token === undo.token ? undefined : previous));
    });
  }, [app.crmBusy, app.demoMode, undo]);

  async function reloadLog() {
    if (!workspace) return;
    const items = await fetchRecentActivities(workspace, 80);
    if (active.current !== scope) return;
    app.setActivityLog(
      items.flatMap((item) => {
        const lead = app.leads.find((l) => l.id === item.leadId);
        return lead
          ? [
              {
                id: item.id,
                leadId: lead.id,
                leadName: lead.name,
                company: lead.company,
                timestamp: new Date(item.createdAt),
                action: item.activityType,
                metadata: item.metadata,
              },
            ]
          : [];
      }),
    );
  }

  async function save(
    lead: Lead,
    kind: Kind,
    field?: keyof Lead,
    value?: string,
    details?: Record<string, string>,
  ) {
    if (pending.current || app.crmBusy || (kind !== 'edit' && app.isAnimatingRef.current)) {
      app.showCallNoticeMessage({
        kind: 'error',
        message: 'Save in progress. Retry this change in a moment.',
      });
      return;
    }
    pending.current = true;
    setSaving(true);
    try {
      let token = crypto.randomUUID().toString();
      if (!app.demoMode) {
        const { data, error } = await supabase.rpc('dashboard_action', {
          workspace,
          contact: lead.id,
          kind,
          field_name: field,
          field_value: value,
          details,
        });
        if (error) throw error;
        token = data;
      }
      if (active.current !== scope) return;
      setLast({ scope, lead, kind, token, field, log: app.activityLog });
      if (field)
        app.setLeads((rows) => rows.map((row) => (row.id === lead.id ? { ...row, [field]: value } : row)));
      if (kind !== 'edit') {
        if (app.demoMode) {
          if (details) void app.addActivity('call', lead, details);
          void app.addActivity(
            kind,
            lead,
            details ? { origin: 'call' } : kind === 'notes' ? { notes: value } : {},
          );
        }
        app.triggerSwipeAction(kind);
        if (!app.demoMode) await reloadLog();
      }
    } catch (error) {
      app.showCallNoticeMessage({
        kind: 'error',
        message: 'Could not confirm save. Check History and retry.',
      });
      console.error(error);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  async function undoLast() {
    if (!undo || busy || pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      if (!app.demoMode) {
        const { error } = await supabase.rpc('dashboard_action', {
          workspace,
          contact: undo.lead.id,
          kind: 'undo',
          undo_token: undo.token,
        });
        if (error) throw new Error(error.message);
      }
      if (active.current !== scope) return;
      const { field, lead } = undo;
      if (field)
        app.setLeads((rows) =>
          rows.map((row) => (row.id === lead.id ? { ...row, [field]: lead[field] } : row)),
        );
      if (app.demoMode) {
        if (undo.kind !== 'edit') {
          const previousIds = new Set(undo.log.map(item => item.id));
          app.setActivityLog(current => [
            ...current.filter(item => !previousIds.has(item.id) &&
              (item.metadata?.status === 'initiated' || item.action === 'email')),
            ...undo.log,
          ]);
        }
      } else await reloadLog();
      app.setCurrentIndex(app.leads.findIndex((l) => l.id === lead.id));
      setLast(undefined);
      app.showCallNoticeMessage({
        kind: 'success',
        message: undo.kind === 'next' ? 'Skipped lead restored.' : 'Last action undone.',
      });
    } catch (error) {
      app.showCallNoticeMessage({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Undo failed.',
      });
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const handleLeadEdit: AppContextType['handleLeadEdit'] = (id, field, value) => {
    const lead = app.leads.find((l) => l.id === id);
    if (lead && typeof value === 'string') void save(lead, 'edit', field, value);
    else app.handleLeadEdit(id, field, value);
  };
  const triggerSwipeAction: AppContextType['triggerSwipeAction'] = (kind, hook) => {
    if (kind === 'email' || kind === 'notes') return app.triggerSwipeAction(kind, hook);
    if (app.currentLead && !app.isDone) void save(app.currentLead, kind);
  };
  return {
    handleLeadEdit,
    triggerSwipeAction,
    handleSaveNotes: (notes: string) =>
      app.currentLead && void save(app.currentLead, 'notes', 'notes', notes),
    handleCallOutcome: (status: CallOutcome, notes: string) => {
      if (!app.callOutcomeLead) return;
      void save(app.callOutcomeLead, outcomes[status], undefined, undefined, { status, notes: notes.trim() });
      app.closeCallOutcomeModal();
    },
    undoLast,
    canUndo: !!undo && !busy,
    saving,
    clearUndo: () => setLast(undefined),
    undoLead: undo?.lead.id,
    undoField: undo?.field,
  };
}
