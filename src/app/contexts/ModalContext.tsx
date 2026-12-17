'use client';

import { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { Lead } from '../data/leads';
import { CallNotice } from '../types/import';
import type { CallOutcome } from '../types/activity';
import type { SwipeAction } from '../components/LeadCard';
import { useAuth } from './AuthContext';
import { useActivity } from './ActivityContext';
import { useLeads } from './LeadsContext';
import { buildTelHref } from '../lib/utils';

interface ModalContextType {
  showNotesModal: boolean;
  setShowNotesModal: (v: boolean) => void;
  showEmailModal: boolean;
  setShowEmailModal: (v: boolean) => void;
  showLeadSearch: boolean;
  setShowLeadSearch: (v: boolean | ((prev: boolean) => boolean)) => void;
  showDeleteConfirm: boolean;
  setShowDeleteConfirm: (v: boolean) => void;
  showImportModal: boolean;
  setShowImportModal: (v: boolean) => void;
  showCrmModal: boolean;
  setShowCrmModal: (v: boolean) => void;

  restorePracticeCall: (lead: Lead) => void;
  callNotice: CallNotice | null;
  promptLeadCall: (lead: Lead | null, options?: { demoMode?: boolean }) => void;
  promptLeadEmail: (lead: Lead | null) => void;
  showCallNoticeMessage: (notice: CallNotice) => void;

  showCallOutcomeModal: boolean;
  callOutcomeLead: Lead | null;
  handleCallOutcome: (outcome: CallOutcome, notes: string) => void;
  closeCallOutcomeModal: () => void;
  
  handleSaveNotes: (notes: string) => void;
}

const ModalContext = createContext<ModalContextType | null>(null);

export function useModals() {
  const ctx = useContext(ModalContext);
  if (!ctx) throw new Error('useModals must be used within ModalProvider');
  return ctx;
}

export function ModalProvider({ children }: { children: React.ReactNode }) {
  const { demoMode } = useAuth();
  const { addActivity } = useActivity();
  const { handleLeadEdit, currentIndex, leads, triggerSwipeAction } = useLeads();

  const [showNotesModal, setShowNotesModal] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [showLeadSearch, setShowLeadSearch] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCrmModal, setShowCrmModal] = useState(false);
  const [callNotice, setCallNotice] = useState<CallNotice | null>(null);
  const [showCallOutcomeModal, setShowCallOutcomeModal] = useState(false);
  const [callOutcomeLead, setCallOutcomeLead] = useState<Lead | null>(null);

  const callNoticeTimeoutRef = useRef<number | null>(null);

  const showCallNoticeMessage = useCallback((notice: CallNotice) => {
    setCallNotice(notice);
    if (callNoticeTimeoutRef.current) window.clearTimeout(callNoticeTimeoutRef.current);
    const durationMs = notice.durationMs ?? 2600;
    callNoticeTimeoutRef.current = window.setTimeout(() => { setCallNotice(null); callNoticeTimeoutRef.current = null; }, durationMs);
  }, []);

  const showOutcome = useCallback((lead: Lead) => {
    setCallOutcomeLead(lead);
    setShowCallOutcomeModal(true);
  }, []);

  const promptLeadCall = useCallback((lead: Lead | null, options?: { demoMode?: boolean }) => {
    if (!lead) { showCallNoticeMessage({ kind: 'error', message: 'No lead selected to call.' }); return; }
    const telHref = buildTelHref(lead.phone);
    if (!telHref) {
      showCallNoticeMessage({
        kind: 'error',
        message: `${lead.name} has no phone number. Call not initiated.`,
        durationMs: 7000,
      });
      return;
    }
    // Fire the tel: link to open the user's dialer
    if (!demoMode && !options?.demoMode) {
      const telLink = document.createElement('a');
      telLink.href = telHref; telLink.style.display = 'none'; telLink.setAttribute('aria-hidden', 'true');
      document.body.appendChild(telLink); telLink.click(); telLink.remove();
    }
    // Log initial call activity and increment call attempts
    void addActivity('call', lead, { status: 'initiated' });
    handleLeadEdit(lead.id, 'callAttempts', lead.callAttempts + 1);
    // Open the Call Outcome Modal
    showOutcome(lead);
  }, [addActivity, handleLeadEdit, showCallNoticeMessage, demoMode, showOutcome]);

  const handleCallOutcome = useCallback((outcome: CallOutcome, notes: string) => {
    if (!callOutcomeLead) return;
    const metadata: Record<string, unknown> = { status: outcome };
    if (notes.trim()) metadata.notes = notes.trim();
    void addActivity('call', callOutcomeLead, metadata);

    const outcomeActions: Record<CallOutcome, SwipeAction> = {
      connected: 'connected',
      voicemail: 'voicemail',
      no_answer: 'next',
      busy: 'next',
      wrong_number: 'lost',
      declined: 'lost',
    };
    triggerSwipeAction(outcomeActions[outcome], (action, lead) => addActivity(action, lead, { origin: 'call' }));
    setShowCallOutcomeModal(false);
    setCallOutcomeLead(null);
  }, [addActivity, callOutcomeLead, triggerSwipeAction]);

  const closeCallOutcomeModal = useCallback(() => {
    setShowCallOutcomeModal(false);
    setCallOutcomeLead(null);
  }, []);

  const promptLeadEmail = useCallback((lead: Lead | null) => {
    if (!lead) { showCallNoticeMessage({ kind: 'error', message: 'No lead selected to email.' }); return; }
    if (!lead.email.trim()) { showCallNoticeMessage({ kind: 'error', message: `${lead.name} does not have an email address.` }); return; }
    setShowEmailModal(true);
  }, [showCallNoticeMessage]);

  const handleSaveNotes = useCallback((notes: string) => {
    const currentLead = leads[currentIndex] ?? leads[leads.length - 1] ?? null;
    if (!currentLead) return;
    handleLeadEdit(currentLead.id, 'notes', notes);
    triggerSwipeAction('notes', (action, lead) => addActivity(action, lead, { notes }));
  }, [addActivity, currentIndex, handleLeadEdit, leads, triggerSwipeAction]);

  useEffect(() => {
    return () => { if (callNoticeTimeoutRef.current) window.clearTimeout(callNoticeTimeoutRef.current); };
  }, []);

  return (
    <ModalContext.Provider value={{
      showNotesModal, setShowNotesModal, showEmailModal, setShowEmailModal,
      showLeadSearch, setShowLeadSearch, showDeleteConfirm, setShowDeleteConfirm,
      showImportModal, setShowImportModal, showCrmModal, setShowCrmModal,
      restorePracticeCall: showOutcome, callNotice, promptLeadCall, promptLeadEmail, showCallNoticeMessage,
      showCallOutcomeModal, callOutcomeLead, handleCallOutcome, closeCallOutcomeModal,
      handleSaveNotes
    }}>
      {children}
    </ModalContext.Provider>
  );
}
