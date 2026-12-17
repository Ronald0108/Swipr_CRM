'use client';

import { useEffect } from 'react';
import { BarChart3 } from 'lucide-react';
import { useApp } from '@/app/providers';
import { LeadActivityRow } from './LeadActivityRow';

export function LeadHistory({ leadId }: { leadId: string }) {
  const {
    demoMode, activeOrganization, session, detailActivityFilter, setDetailActivityFilter,
    leadActivityItems, refreshLeadActivities,
  } = useApp();

  const visibleActivities = leadActivityItems.filter((item) =>
    (!demoMode || detailActivityFilter !== 'calls' || item.action === 'call') &&
    (!demoMode || detailActivityFilter !== 'statuses' || ['connected', 'next', 'voicemail', 'lost'].includes(item.action)) &&
    item.leadId === leadId && (detailActivityFilter !== 'emails' || item.action === 'email'),
  );

  // Fetch activities from the database when lead or filter changes
  useEffect(() => {
    if (leadId) {
      refreshLeadActivities(leadId, detailActivityFilter);
    }
  }, [leadId, detailActivityFilter, refreshLeadActivities]);

  return (
    <>
      <div className="mb-3 flex items-center gap-2">
        {([
          { key: 'all', label: 'All' },
          { key: 'statuses', label: 'Statuses' },
          { key: 'calls', label: 'Calls' },
          { key: 'emails', label: 'Emails' },
        ] as const).map((filter) => (
          <button
            key={filter.key}
            onClick={() => setDetailActivityFilter(filter.key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              detailActivityFilter === filter.key ? 'bg-neutral-800 dark:bg-neutral-600 text-white' : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800'
            }`}
          >
            {filter.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {visibleActivities.length === 0 ? (
          <div className="h-full rounded-2xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-center text-center px-6 bg-white/70 dark:bg-black">
            <div>
              <BarChart3 className="w-8 h-8 text-neutral-400 mx-auto mb-3" />
              <p className="text-neutral-600 dark:text-neutral-300 text-sm">
                {detailActivityFilter === 'emails' ? 'No emails found for this lead.' : 'No activity yet for this lead.'}
              </p>
            </div>
          </div>
        ) : (
          visibleActivities.map((item) => (
            <LeadActivityRow
              key={`${session?.user.id}:${activeOrganization?.id}:${item.id}`}
              item={item}
              organizationId={activeOrganization?.id}
            />
          ))
        )}
      </div>
    </>
  );
}
