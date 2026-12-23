import type { ReactNode } from "react";

interface ToolWorkspaceProps {
  children: ReactNode;
  title?: string;
}

export function ToolWorkspace({
  children,
  title = "Workspace",
}: ToolWorkspaceProps) {
  return (
    <section
      aria-labelledby="workspace-title"
      className="card -mx-2 p-3 sm:mx-0 sm:p-6 lg:p-8"
    >
      <h2 className="sr-only" id="workspace-title">
        {title}
      </h2>
      {children}
    </section>
  );
}
