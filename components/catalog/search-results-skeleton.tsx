const rows = ["first", "second", "third", "fourth", "fifth"] as const;

export function SearchResultsSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-live="polite"
      className="min-h-0 flex-1 overflow-hidden px-5 py-3"
      role="status"
    >
      <span className="sr-only">Loading tool catalog</span>
      <div
        aria-hidden="true"
        className="animate-pulse motion-reduce:animate-none"
      >
        {rows.map((row, index) => (
          <div className="flex min-h-16 items-center gap-3" key={row}>
            <div className="size-11 shrink-0 rounded-full bg-panel-muted" />
            <div className="min-w-0 flex-1">
              <div
                className={`h-4 rounded-full bg-panel-muted ${index % 2 ? "w-2/5" : "w-3/5"}`}
              />
              <div className="mt-2 h-3 w-4/5 rounded-full bg-panel-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
