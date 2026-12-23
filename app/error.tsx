"use client";

import { ArrowLink, Button } from "@/components/ui/button";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <div className="page-section pt-8 lg:pt-16" role="alert">
      <h1 className="hero-title">
        <span className="tone-muted">Something</span> went wrong
      </h1>
      <p className="mt-5 max-w-md text-lg leading-8 text-ink-muted">
        This page could not be shown. Nothing you entered was sent anywhere.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button icon="rotate-cw" onClick={retry} size="large">
          Try again
        </Button>
        <ArrowLink href="/">Go to the home page</ArrowLink>
      </div>
    </div>
  );
}
