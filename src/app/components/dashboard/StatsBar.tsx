'use client';

import { SettingsMenu } from './SettingsMenu';

export function StatsBar() {
  return (
    <header className="flex-shrink-0 flex items-center justify-between px-5 py-2.5 glass-panel"
      style={{ borderBottom: '1px solid var(--border-subtle)' }}>

      {/* Left: Logo */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl overflow-hidden flex items-center justify-center"
          style={{ background: 'var(--input-bg)', border: '1px solid var(--border-subtle)' }}>
          <img src="/images/logo_transparent.png" alt="Swipr logo" className="w-full h-full object-cover" />
        </div>
        <span className="text-[var(--text-primary)] text-sm font-semibold tracking-tight hidden sm:block">Swipr</span>
      </div>

      <SettingsMenu />
    </header>
  );
}
