'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Lead } from '../data/leads';
import { useApp } from '../providers';
import { usePractice } from './PracticeContext';

interface Step {
  number: number;
  selector: string;
  text: string;
  key?: string;
}

function nextStep(app: ReturnType<typeof useApp>, sent: boolean, exported: boolean): Step {
  const { leads, currentIndex, activityLog, showCrmModal, isDone } = app;
  if (showCrmModal) {
    if (!leads.length) return { number: 2, selector: '[data-guide="import"]', text: 'Import three practice leads from HubSpot.' };
    if (isDone && !exported) return { number: 7, selector: '[data-guide="export"]', text: 'Choose Export to review the pending contact changes.' };
    return { number: exported ? 7 : 2, selector: '[aria-label="Close Integrations"]',
      text: exported ? 'Export complete. Close Integrations to see your results.' : 'Three leads imported. Close Integrations to start calling.' };
  }
  if (!leads.length) {
    if (document.querySelector('[data-guide="integrations"]')) return { number: 2, selector: '[data-guide="integrations"]', text: 'Choose Integrations under Workspace tools.' };
    if (document.querySelector('[data-guide="account"]')) return { number: 2, selector: '[data-guide="account"]', text: 'Open Account Settings.' };
    return { number: 2, selector: '[aria-label="Settings"]', text: 'Open the settings menu to find your CRM.' };
  }
  if (isDone) return { number: 7, selector: '[data-guide="update"]', text: 'Choose Update CRM to review changes and confirm the export.' };
  if (leads[0].title.toLowerCase() !== 'operations director') {
    return { number: 3, selector: '[data-guide="title"]', text: 'Click Operations Manager. Change it to Operations Director and press Enter or tap outside.' };
  }
  const called = activityLog.some(item => item.action === 'call' && item.metadata?.status === 'connected');
  if (!called) return { number: 4, selector: '[aria-label="Call"]', text: 'Call Maya with C or the Call button. Your dialler stays closed.', key: 'c' };
  if (!sent) {
    if (currentIndex > 0) return { number: 5, selector: '[data-guide="previous"]', text: 'Swipr advanced automatically. Return to Maya with ↑ or Previous.', key: 'arrowup' };
    return { number: 5, selector: '[aria-label="History"]', text: 'Open Maya’s History with H to send the call note.', key: 'h' };
  }
  if (!currentIndex) return { number: 6, selector: '[data-guide="forward"]', text: 'Use ↓ or Next to return to Sam.', key: 'arrowdown' };
  if (currentIndex === 1) return { number: 6, selector: '[data-guide="next"]', text: 'Sam has no phone number. Skip with S or the Skip button.', key: 's' };
  return { number: 6, selector: '[aria-label="Call"]', text: 'Call Jordan with C or the Call button.', key: 'c' };
}

function Coach({ exported }: { exported: boolean }) {
  const app = useApp();
  const practice = usePractice()!;
  const bubble = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step | null>(null);

  useLayoutEffect(() => {
    let target: HTMLElement | null = null;
    let current: Step | null = null;
    let animation = 0;
    let followUntil = 0;
    function position() {
      const box = bubble.current;
      const ring = frame.current;
      if (!box || !ring || !target) return;
      const rect = target.getBoundingClientRect();
      const gap = 15;
      const width = box.offsetWidth;
      const height = box.offsetHeight;
      const beside = target.dataset.guide !== 'update' && innerWidth >= 760 && rect.left > width + 28;
      const above = rect.top > height + 26;
      const left = beside ? rect.left - width - gap : rect.left + (rect.width - width) / 2;
      const top = beside ? rect.top + (rect.height - height) / 2 : above ? rect.top - height - gap : rect.bottom + gap;
      box.style.left = Math.max(12, Math.min(left, innerWidth - width - 12)) + 'px';
      box.style.top = Math.max(10, Math.min(top, innerHeight - height - 10)) + 'px';
      if (performance.now() < followUntil) {
        cancelAnimationFrame(animation);
        animation = requestAnimationFrame(position);
      }
      Object.assign(ring.style, { left: rect.left - 4 + 'px', top: rect.top - 4 + 'px',
        width: rect.width + 8 + 'px', height: rect.height + 8 + 'px' });
    }
    function refresh() {
      const modal = app.showCallOutcomeModal || app.overlayInfo || document.querySelector('dialog[open]');
      const next = modal ? null : nextStep(app, !!practice.sent.length, exported);
      const elements = next && document.querySelectorAll<HTMLElement>(next.selector);
      const element = elements?.[elements.length - 1] ?? null;
      if (element !== target || next?.selector !== current?.selector) {
        // Keep the spotlight aligned during dashboard and menu transitions.
        followUntil = performance.now() + 650;
        target = element;
        current = next;
        setStep(next);
        if (target) {
          const rect = target.getBoundingClientRect();
          if (innerWidth < 760 || rect.top < 155 || rect.bottom > innerHeight - 50) {
            target.scrollIntoView({ block: 'center', behavior: 'instant' });
          }
          if (!(target instanceof HTMLInputElement)) target.focus({ preventScroll: true });
        }
      }
      if (target) {
        cancelAnimationFrame(animation);
        animation = requestAnimationFrame(position);
      }
    }
    // Follow portal menus, native dialogs and the dashboard's sliding lead cards.
    const observer = new MutationObserver(refresh);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    refresh();
    function guard(event: MouseEvent | KeyboardEvent) {
      const el = event.target;
      if (!(el instanceof Element) || el.closest('.practice-guide, dialog, [aria-label="Undo last action"], [aria-label="Call Outcome"]')) return;
      if (event instanceof KeyboardEvent) {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          if (el !== target && event.key !== 'Tab') event.preventDefault();
          return;
        }
        if (event.key === 'Tab' || event.key === 'Escape') return;
        if (current?.key === event.key.toLowerCase() && !app.overlayInfo) return;
        if (event.key !== 'Enter' && event.key !== ' ') {
          event.stopPropagation();
          return;
        }
      }
      if (target?.contains(el) && !app.overlayInfo) return;
      event.preventDefault();
      event.stopPropagation();
    }
    window.addEventListener('click', guard, true);
    window.addEventListener('keydown', guard, true);
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(animation);
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
      window.removeEventListener('click', guard, true);
      window.removeEventListener('keydown', guard, true);
    };
  }, [app, practice, exported]);

  if (!step || app.overlayInfo || app.showCallOutcomeModal) return null;
  return (
    <>
      <div ref={frame} className="practice-frame" />
      <div ref={bubble} className="practice-guide" aria-live="polite">
        <div><strong>Practice · {step.number} of 8</strong><button onClick={practice.exit}>Exit tutorial</button></div>
        <p>{step.text}</p>
      </div>
    </>
  );
}

export function Walkthrough({ mode, start, exported }: {
  mode: 'welcome' | 'guided' | 'free' | 'complete';
  start: () => void;
  exported: Lead[];
}) {
  const practice = usePractice()!;
  const { statsCount, activityLog } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const welcome = mode === 'welcome';
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [mode]);
  if (mode === 'guided') return <Coach exported={!!exported.length} />;
  if (mode === 'free') return (
    <nav className="practice-tools">
      <button onClick={start}>Restart walkthrough</button><a href="/">Back to home</a>
    </nav>
  );
  const results = [
    ['Leads reviewed', Object.values(statsCount).reduce((sum, value) => sum + value, 0)],
    ['Connected', statsCount.connected], ['Voicemail', statsCount.voicemail],
    ['Skipped', statsCount.next], ['Call outcomes sent to HubSpot', activityLog.filter(item => item.action === 'call' && practice.sent.includes(item.id)).length],
    ['Position updated', exported.filter(lead => lead.id === 'demo-lead-1' && lead.title !== 'Operations Manager').length],
  ];
  return (
    <dialog ref={dialog} className="practice-intro" aria-labelledby="practice-title" onCancel={practice.exit}>
      <small>Practice session · {welcome ? 1 : 8} of 8</small>
      <h1 id="practice-title">{welcome ? 'Learn Swipr in 2 minutes' : 'Practice complete'}</h1>
      {welcome ? <p>Practice importing, calling and updating leads using a simulated HubSpot account.</p> :
        <dl>{results.map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>}
      <div className="practice-actions">
        {welcome && <button onClick={start}>Start walkthrough</button>}
        <button onClick={practice.exit}>Explore freely</button>
        {!welcome && <button onClick={start}>Restart walkthrough</button>}
        <a href="/">Back to home</a>
      </div>
    </dialog>
  );
}
