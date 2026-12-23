import { StepList } from "@/components/content/step-list";

interface ToolInstructionsProps {
  steps: readonly string[];
  toolName: string;
}

export function ToolInstructions({ steps, toolName }: ToolInstructionsProps) {
  if (steps.length === 0) return null;

  return (
    <section aria-labelledby="tool-instructions-title">
      <h2 className="content-title mb-4" id="tool-instructions-title">
        How to use {toolName}
      </h2>
      <StepList steps={steps} />
    </section>
  );
}
