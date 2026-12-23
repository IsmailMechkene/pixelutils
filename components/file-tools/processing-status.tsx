import { Progress } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icon";
import type { FileToolStatus } from "@/lib/file-tools/types";

interface ProcessingStatusProps {
  status: FileToolStatus;
  message?: string;
  /** Percent done, when the work can report it. */
  progress?: number;
}

const statusCopy: Record<FileToolStatus, string> = {
  idle: "",
  ready: "Ready.",
  processing: "Working on it.",
  success: "Done.",
  error: "That did not work. Try again.",
};

export function ProcessingStatus({
  status,
  message,
  progress,
}: ProcessingStatusProps) {
  if (status === "idle") return null;

  const text = message ?? statusCopy[status];
  if (status === "processing" && progress !== undefined) {
    return <Progress label={text} value={progress} />;
  }

  const isError = status === "error";
  const icon = isError
    ? "triangle-alert"
    : status === "processing"
      ? "loader-circle"
      : "circle-check";

  return (
    <p
      aria-live={isError ? "assertive" : "polite"}
      className={`mt-4 flex items-start gap-2.5 text-sm leading-6 ${
        isError
          ? "rounded-control bg-danger-soft px-4 py-3 text-danger"
          : "px-1 text-ink-muted"
      }`}
      role={isError ? "alert" : "status"}
    >
      <Icon
        className={`mt-1 size-4 shrink-0 ${
          status === "processing"
            ? "animate-spin motion-reduce:animate-none"
            : ""
        }`}
        name={icon}
      />
      <span className="min-w-0 wrap-anywhere">{text}</span>
    </p>
  );
}
