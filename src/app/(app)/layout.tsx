import { Suspense } from 'react';
import { AppProvider } from '../providers';
import { LoadingDots } from '../components/LoadingDots';

export const dynamic = 'force-dynamic';

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="h-screen w-screen flex flex-col items-center justify-center gap-4 bg-black text-white">
          <LoadingDots />
          <span className="text-sm font-medium text-white/75">Loading Swipr</span>
        </div>
      }
    >
      <AppProvider>{children}</AppProvider>
    </Suspense>
  );
}
