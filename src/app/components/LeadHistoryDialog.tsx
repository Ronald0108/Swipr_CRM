'use client';

import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { PracticeHint, usePractice } from '../demo/PracticeContext';
import { LeadHistory } from './LeadHistory';

export function LeadHistoryDialog({ leadId, leadName, onClose }: {
  leadId: string;
  leadName: string;
  onClose: () => void;
}) {
  const practice = usePractice();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialogRef.current?.close();
      }}
      className="lead-dialog m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-3xl border border-[var(--glass-border)] bg-[var(--surface-overlay)] text-[var(--text-primary)] shadow-2xl backdrop:bg-black/60"
    >
      <div className="flex max-h-[85dvh] flex-col p-5 sm:p-6">
        <header className="mb-4 flex shrink-0 items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="text-lg font-semibold">Lead History</h2>
            <p className="text-sm text-[var(--text-secondary)]">{leadName}</p>
          </div>
          <button
            type="button"
            aria-label="Close lead history"
            onClick={() => dialogRef.current?.close()}
            className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-[var(--input-bg)]"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </header>
        <PracticeHint>
          {practice?.sent.length ? '5 of 8 · HubSpot updated. Close History to continue.' : '5 of 8 · Find your saved call and choose Update HubSpot.'}
        </PracticeHint>
        <LeadHistory leadId={leadId} />
      </div>
    </dialog>
  );
}
