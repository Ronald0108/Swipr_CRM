import type { ReactNode } from 'react';
import { Clock3, MapPin } from 'lucide-react';

interface HeroProps {
  name: ReactNode;
  company: ReactNode;
  position: ReactNode;
  initials: string;
  source: string;
  status: string;
  location: string;
  timezone: string;
  callAttempts: number;
}

export function LeadCardHero({ name, company, position, initials, source, status, location, timezone, callAttempts }: HeroProps) {
  return (
    <section className="new-dashboard-hero relative min-h-[310px] overflow-hidden p-6 sm:min-h-[370px] sm:p-8">
      <div className="new-dashboard-contours absolute inset-0 opacity-60" />
      <div className="relative z-10 flex items-start justify-between gap-4">
        <div className="flex items-center gap-3 text-white">
          <div className="grid h-11 w-11 place-items-center rounded-full border border-white/30 bg-white/15 dark:bg-black text-sm font-black backdrop-blur-md">
            {initials}
          </div>
          <div>
            {name}
            <p className="mt-0.5 text-xs text-white/75">{source}</p>
          </div>
        </div>
        <span className="rounded-full border border-white/20 bg-neutral-800 px-4 py-2 text-xs font-bold text-white">
          {status}
        </span>
      </div>

      <div className="absolute inset-x-6 bottom-7 z-10 max-w-[760px] text-white sm:inset-x-8 sm:bottom-9">
        {company}
        {position}
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-white/75 sm:text-sm">
          <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" />{location || 'Location unknown'}</span>
          <span className="inline-flex items-center gap-1.5"><Clock3 className="h-4 w-4" />{timezone || 'Timezone unknown'}</span>
          <span>{callAttempts} call attempt{callAttempts === 1 ? '' : 's'}</span>
        </div>
      </div>
    </section>
  );
}
