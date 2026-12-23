interface StepListProps {
  steps: readonly string[];
  className?: string;
}

export function StepList({ steps, className = "" }: StepListProps) {
  return (
    <ol className={`grouped-list ${className}`}>
      {steps.map((step, index) => (
        <li
          className="flex items-start gap-4 p-4 text-base leading-7 sm:px-5"
          key={step}
        >
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-mint text-sm font-medium text-mint-ink tabular-nums"
          >
            {index + 1}
          </span>
          <span className="pt-0.5">{step}</span>
        </li>
      ))}
    </ol>
  );
}
