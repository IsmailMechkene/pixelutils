import { Icon } from "@/components/ui/icon";

interface ErrorMessageProps {
  message?: string;
  id?: string;
}

export function ErrorMessage({ message, id }: ErrorMessageProps) {
  if (!message) return null;

  return (
    <p
      className="flex gap-3 rounded-control bg-danger-soft px-4 py-3 text-sm leading-6 text-danger"
      id={id}
      role="alert"
    >
      <Icon className="mt-1 size-4 shrink-0" name="triangle-alert" />
      <span className="min-w-0 wrap-anywhere">{message}</span>
    </p>
  );
}
