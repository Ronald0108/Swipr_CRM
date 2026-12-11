'use client';

import { use } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/app/providers';
import { LeadHistory } from '@/app/components/LeadHistory';

export default function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const {
    leads,
  } = useApp();

  const detailLeadId = decodeURIComponent(id);
  const detailLead = leads.find((lead) => lead.id === detailLeadId) ?? null;
  if (!detailLead) {
    return (
      <div className="new-dashboard h-screen w-screen flex items-center justify-center">
        <div className="text-center">
          <p className="text-[#342044] dark:text-white text-lg font-semibold">Lead not found</p>
          <p className="text-[#9583a5] dark:text-white text-sm mt-2">This lead may have been deleted or is unavailable.</p>
          <button
            onClick={() => router.push('/dashboard')}
            className="mt-5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="new-dashboard h-screen w-screen overflow-hidden flex flex-col text-[#342044] dark:text-white">
      <header className="flex items-center justify-between border-b px-6 py-4" style={{ borderColor: 'rgba(124,58,237,0.16)' }}>
        <button
          onClick={() => router.push('/dashboard')}
          className="rounded-xl border border-[#dfd1f4] dark:border-neutral-800 bg-white/60 dark:bg-black px-4 py-2 text-sm font-semibold text-[#6f5b7e] dark:text-white hover:bg-[#f1eafa] dark:hover:bg-neutral-900"
        >
          Return to Dashboard
        </button>
        <div className="text-right">
          <p className="text-[#342044] dark:text-white text-sm font-semibold">{detailLead.name}</p>
          <p className="text-[#9583a5] dark:text-white text-xs">{detailLead.company}</p>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col md:flex-row">
        <section className="flex min-h-0 min-w-0 flex-1 flex-col px-4 py-5 sm:px-6">
          <div className="rounded-2xl border p-5 mb-4 bg-white/85 dark:bg-black" style={{ borderColor: 'rgba(124,58,237,0.16)', boxShadow: '0 18px 45px rgba(74,38,112,0.08)' }}>
            <h2 className="text-[#342044] dark:text-white text-xl font-bold">{detailLead.name}</h2>
            <p className="text-[#6f5b7e] dark:text-white text-sm mt-1">{detailLead.title} · {detailLead.company}</p>
          </div>

          <LeadHistory leadId={detailLeadId} />
        </section>

        <aside className="shrink-0 border-t bg-white/30 p-4 dark:bg-black md:w-56 md:border-l md:border-t-0 lg:w-80 lg:p-5" style={{ borderColor: 'rgba(124,58,237,0.16)' }}>
          <div className="rounded-2xl border p-4 bg-white/75 dark:bg-black" style={{ borderColor: 'rgba(124,58,237,0.16)' }}>
            <p className="text-xs uppercase tracking-wider text-[#9583a5] dark:text-white mb-2">Lead Summary</p>
            <p className="text-[#342044] dark:text-white font-semibold">{detailLead.name}</p>
            <p className="text-[#6f5b7e] dark:text-white text-sm mt-1">{detailLead.title}</p>
            <p className="text-[#9583a5] dark:text-white text-sm">{detailLead.company}</p>
            <div className="mt-3 space-y-1 text-xs text-[#6f5b7e] dark:text-white">
              <p data-phone-number={detailLead.phone}>Phone: <span itemProp="telephone">{detailLead.phone || 'N/A'}</span></p>
              <p className="break-all">Email: {detailLead.email || 'N/A'}</p>
              <p>Score: {detailLead.score ?? 0}</p>
            </div>
          </div>
        </aside>
      </main>

    </div>
  );
}
