import type { Metadata } from "next";

import { StepList } from "@/components/content/step-list";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonClass } from "@/components/ui/button";
import { createPageMetadata } from "@/lib/seo/metadata";
import { staticPageSeo } from "@/lib/seo/static-pages";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = createPageMetadata(staticPageSeo.contact);

export default function ContactPage() {
  return (
    <div className="page-section pt-2">
      <Breadcrumbs
        items={[{ href: "/", label: "Home" }, { label: "Contact" }]}
      />
      <div className="mt-3 grid gap-10 lg:grid-cols-2 lg:gap-16">
        <div>
          <h1 className="page-title">
            <span className="tone-muted">Found a problem?</span> Tell us about
            it
          </h1>
          <p className="mt-5 text-lg leading-8 text-ink-muted">
            Reports about wrong results, confusing screens and missing tools are
            all welcome.
          </p>
          {siteConfig.contactEmail ? (
            <a
              className={buttonClass(
                "primary",
                "large",
                "mt-8 w-full sm:w-auto",
              )}
              href={`mailto:${siteConfig.contactEmail}?subject=PixelUtils%20feedback`}
            >
              Email {siteConfig.contactEmail}
            </a>
          ) : null}
          <h2 className="content-title mt-8" id="social-title">
            PixelUtils on social media
          </h2>
          <ul
            aria-labelledby="social-title"
            className="mt-4 flex flex-wrap gap-3"
          >
            {siteConfig.socialLinks.map((link) => (
              <li key={link.href}>
                <a
                  className={buttonClass("panel", "large")}
                  href={link.href}
                  rel="me"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <section aria-labelledby="include-title">
          <h2 className="content-title" id="include-title">
            What to include
          </h2>
          <StepList
            className="mt-4"
            steps={[
              "The name of the tool and what you were trying to do.",
              "What you expected, and what happened instead.",
              "Your browser and device, for example Safari on an iPhone.",
            ]}
          />
          <p className="mt-4 text-base leading-7 text-ink-muted">
            Please leave out passwords, tokens and private files. A made-up
            example that shows the same problem is enough.
          </p>
        </section>
      </div>
    </div>
  );
}
