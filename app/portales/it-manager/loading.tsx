export default function Loading() {
  return (
    <div className="p-6" aria-busy="true" aria-live="polite">
      <div className="mb-6 space-y-2">
        <div className="h-6 w-52 rounded-sm bg-ink-10 animate-pulse" />
        <div className="h-4 w-72 rounded-sm bg-ink-10 animate-pulse" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="rounded-md border border-brand-10 bg-ink-0 p-3.5">
            <div className="h-3 w-20 rounded-sm bg-ink-10 animate-pulse mb-2" />
            <div className="h-7 w-14 rounded-sm bg-ink-10 animate-pulse" />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        {[0, 1, 2, 3, 4].map(i => (
          <div key={i} className="h-16 rounded-md border border-brand-10 bg-ink-0 animate-pulse" />
        ))}
      </div>
      <span className="sr-only">Cargando información del portal…</span>
    </div>
  )
}
