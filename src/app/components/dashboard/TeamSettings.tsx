export function TeamSettings({ embedded = false }: { embedded?: boolean }) {
  return (
    <section className={embedded ? 'p-4 sm:p-6' : 'mx-auto max-w-3xl p-4 sm:p-8'}>
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900 p-5 text-white">
        {!embedded && <h1 className="text-lg font-semibold">Contact support</h1>}
        <p className="text-sm text-neutral-300">
          Email support to add or remove a team member or change their role.
        </p>
        <a
          href="mailto:swiprcrm@gmail.com"
          className="mt-4 inline-flex rounded-xl bg-neutral-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-600"
        >
          swiprcrm@gmail.com
        </a>
      </div>
    </section>
  );
}
