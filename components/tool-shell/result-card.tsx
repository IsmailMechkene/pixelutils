import type { ReactNode } from "react";

interface ResultCardProps {
  id: string;
  label: string;
  /** The result as plain text, one fact per line. */
  value: string;
  /** The line to show large. Defaults to the first one. */
  headline?: string;
  emptyMessage: string;
  help?: string;
  actions?: ReactNode;
}

/** A short answer in large type, for calculators and checkers. */
export function ResultCard({
  id,
  label,
  value,
  headline = value.split("\n")[0] ?? "",
  emptyMessage,
  help,
  actions,
}: ResultCardProps) {
  const details = value.split("\n").filter((line) => line && line !== headline);
  return (
    <section
      aria-labelledby={`${id}-label`}
      className="feature-card flex min-h-64 min-w-0 flex-col justify-between gap-8 p-5 sm:p-8"
    >
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h3 className="text-base text-feature-muted" id={`${id}-label`}>
          {label}
        </h3>
        {value ? actions : null}
      </div>
      <div>
        <div aria-atomic="true" aria-live="polite" id={id}>
          {value ? (
            <>
              <p className="text-title font-medium wrap-anywhere">{headline}</p>
              {details.length > 0 ? (
                <ul className="mt-4 grid gap-1 text-base text-feature-muted">
                  {details.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <p className="text-headline text-feature-muted">{emptyMessage}</p>
          )}
        </div>
        {help ? (
          <p className="mt-4 text-sm leading-6 text-feature-muted">{help}</p>
        ) : null}
      </div>
    </section>
  );
}
