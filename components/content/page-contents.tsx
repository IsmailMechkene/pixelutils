interface PageContentsProps {
  sections: readonly { readonly id: string; readonly label: string }[];
  className?: string;
}

/** Jump links: chips on phones, a sticky list beside the text on desktops. */
export function PageContents({ sections, className = "" }: PageContentsProps) {
  return (
    <nav
      aria-label="On this page"
      className={`-mx-4 min-w-0 sm:-mx-6 lg:sticky lg:top-24 lg:mx-0 lg:self-start lg:rounded-card lg:bg-panel lg:p-2 ${className}`}
    >
      <ol className="scroll-row px-4 py-1 sm:px-6 lg:flex-col lg:gap-0.5 lg:p-0">
        {sections.map((section) => (
          <li className="shrink-0 lg:shrink" key={section.id}>
            <a
              className="pressable flex min-h-11 items-center rounded-full bg-panel px-4 text-sm leading-5 font-medium whitespace-nowrap hover:bg-panel-muted lg:rounded-control lg:py-2 lg:whitespace-normal"
              href={`#${section.id}`}
            >
              {section.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
