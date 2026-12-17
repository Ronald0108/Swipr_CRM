'use client';

import { createContext, useContext } from 'react';
import type { CallOutcome } from '../types/activity';

export interface Practice {
  guided: boolean;
  sent: string[];
  send: (id: string) => void;
  exit: () => void;
  outcome: CallOutcome | null;
  notes: string;
  select: (value: CallOutcome) => void;
  write: (value: string) => void;
}

export const PracticeContext = createContext<Practice | null>(null);
export const usePractice = () => useContext(PracticeContext);

export function PracticeHint({ children }: { children: React.ReactNode }) {
  const practice = usePractice();
  if (!practice?.guided) return null;
  return (
    <div className="practice-hint">
      <span>{children}</span>
      <button type="button" onClick={practice.exit}>Exit tutorial</button>
    </div>
  );
}
