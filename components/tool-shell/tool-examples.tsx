import type { ToolExample } from "@/lib/catalog/types";

interface ToolExamplesProps {
  examples: readonly ToolExample[];
}

export function ToolExamples({ examples }: ToolExamplesProps) {
  if (examples.length === 0) return null;

  return (
    <section aria-labelledby="tool-examples-title">
      <h2 className="content-title mb-4" id="tool-examples-title">
        Examples
      </h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
        {examples.map((example) => (
          <article className="card min-w-0 p-5" key={example.name}>
            <h3 className="text-base font-medium">{example.name}</h3>
            <dl className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 text-sm sm:grid-cols-2 [&>div]:min-w-0">
              {[
                { label: "Input", value: example.input },
                { label: "Output", value: example.output },
              ].map((part) => (
                <div key={part.label}>
                  <dt className="text-ink-subtle">{part.label}</dt>
                  <dd className="mt-2 rounded-control bg-canvas p-4 font-mono leading-6 wrap-anywhere whitespace-pre-wrap">
                    {part.value}
                  </dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
      </div>
    </section>
  );
}
