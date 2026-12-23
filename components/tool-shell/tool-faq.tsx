import { Accordion } from "@/components/ui/disclosure";
import type { FaqEntry } from "@/lib/catalog/types";

interface ToolFaqProps {
  entries: readonly FaqEntry[];
}

export function ToolFAQ({ entries }: ToolFaqProps) {
  if (entries.length === 0) return null;

  return (
    <section aria-labelledby="tool-faq-title">
      <h2 className="content-title mb-4" id="tool-faq-title">
        Questions and answers
      </h2>
      <Accordion
        items={entries.map((entry) => ({
          title: entry.question,
          content: entry.answer,
        }))}
      />
    </section>
  );
}
