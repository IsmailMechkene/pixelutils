import Link from "next/link";

import { Icon } from "@/components/ui/icon";
import type { GuideDefinition } from "@/lib/guides/types";

interface GuideCardProps {
  guide: GuideDefinition;
  headingLevel?: "h2" | "h3";
}

export function GuideCard({
  guide,
  headingLevel: Heading = "h3",
}: GuideCardProps) {
  return (
    <Link
      className="card pressable group flex h-full flex-col justify-between gap-6 p-5 hover:bg-accent-soft sm:p-6"
      href={`/guides/${guide.slug}`}
      prefetch={false}
    >
      <span className="block">
        <Heading className="text-headline font-medium text-balance">
          {guide.title}
        </Heading>
        <span className="mt-3 block text-base leading-7 text-ink-muted">
          {guide.summary}
        </span>
      </span>
      <span className="flex items-center justify-between gap-4">
        <span className="text-sm text-ink-subtle">{guide.readingTime}</span>
        <span className="grid size-11 place-items-center rounded-full bg-mint text-mint-ink">
          <Icon className="size-4" name="arrow-right" />
        </span>
      </span>
    </Link>
  );
}
