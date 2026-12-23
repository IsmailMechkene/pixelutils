interface ReadableTextProps {
  /** Names the scrolling area for screen readers. */
  label: string;
  text: string;
}

/** Untrusted text from a file, shown as plain characters in a scrolling box. */
export function ReadableText({ label, text }: ReadableTextProps) {
  return (
    <p
      aria-label={label}
      className="mt-3 max-h-96 overflow-auto rounded-control bg-canvas p-4 text-base leading-7 wrap-anywhere whitespace-pre-wrap"
      role="region"
      // Keyboard users need focus to scroll long text.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      {text}
    </p>
  );
}
