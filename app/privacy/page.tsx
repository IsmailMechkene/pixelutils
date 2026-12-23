import type { Metadata } from "next";

import { TrustPageLayout } from "@/components/content/trust-page-layout";
import { createPageMetadata } from "@/lib/seo/metadata";
import { staticPageSeo } from "@/lib/seo/static-pages";

export const metadata: Metadata = createPageMetadata(staticPageSeo.privacy);

export default function PrivacyPage() {
  return (
    <TrustPageLayout
      name="Privacy"
      sections={[
        { id: "plain-answer", label: "Plain answer" },
        { id: "tool-processing", label: "Tool processing" },
        { id: "local-storage", label: "Local storage" },
        { id: "analytics", label: "Analytics" },
        { id: "advertising", label: "Advertising" },
        { id: "hosting", label: "Hosting" },
        { id: "changes", label: "Changes" },
      ]}
      summary="PixelUtils is built so ordinary tool input can stay in your browser. This page explains what the current application stores, what it does not send, and what may change only with a policy update."
      title={
        <>
          <span className="tone-muted">Your work</span> should remain yours
        </>
      }
      updated="23 December 2026"
    >
      <section id="plain-answer">
        <h2 className="content-title">
          No account. No input upload by default.
        </h2>
        <p className="mt-3">
          PixelUtils does not ask you to create an account to use its published
          tools. The current application has no server endpoint for processing
          tool input or uploaded files. Each tool states its processing boundary
          clearly, so you can decide whether it fits your task before using it.
        </p>
      </section>

      <section id="tool-processing">
        <h2 className="content-title">
          Processing stays close to your device.
        </h2>
        <p className="mt-3">
          Published tools are designed to process input in the browser whenever
          technically possible. Formatting, conversion, generation, and similar
          work happen in the browser tab rather than being sent to PixelUtils.
          Browser extensions, downloads, or other software you choose to use are
          outside PixelUtils&apos;s control and may have their own policies.
        </p>
      </section>

      <section id="local-storage">
        <h2 className="content-title">Small preferences, stored locally.</h2>
        <p className="mt-3">
          Your browser may store a theme preference, favorite and recently used
          tool identifiers, and search terms after you open a matching result.
          Search history can be cleared inside search. Optional activity history
          contains only fixed action labels and timestamps, never tool input or
          output, and is disabled by default for sensitive tools. You can remove
          this information at any time through your browser&apos;s site-data
          controls.
        </p>
      </section>

      <section id="analytics">
        <h2 className="content-title">
          Page visits are counted, without cookies.
        </h2>
        <p className="mt-3">
          PixelUtils uses Cloudflare Web Analytics to see which pages people
          visit and how fast they load. Cloudflare also hosts this site. Its
          script sends the address of the page, the page that linked to it, your
          browser and its version, loading times, and which part of the page was
          slow to appear. It sets no cookies. Cloudflare&apos;s own{" "}
          <a
            className="underline underline-offset-4"
            href="https://developers.cloudflare.com/web-analytics/about/"
          >
            description of the service
          </a>{" "}
          says that it does not collect or use visitors&apos; personal data.
        </p>
        <p className="mt-3">
          Analytics never receives what you type into a tool or into search,
          your files or their names, or your results. PixelUtils never puts
          these in a page address. You can block the script with a content
          blocker, and every tool still works.
        </p>
      </section>

      <section id="advertising">
        <h2 className="content-title">
          No provider code or reserved ad space today.
        </h2>
        <p className="mt-3">
          Advertising and advertising-provider code are not enabled in the
          current application. Disabled ad slots render nothing and reserve no
          space, and the published ads.txt placeholder authorizes no sellers.
          Before advertising is enabled, this notice and any required consent
          controls will be updated. Ads will remain separate from tool controls
          and will not be required to use a tool.
        </p>
      </section>

      <section id="hosting">
        <h2 className="content-title">
          Ordinary requests still reach the host.
        </h2>
        <p className="mt-3">
          Like any website, the hosting platform may process ordinary request
          data such as an IP address, requested path, user agent, and timestamp
          to serve and secure the site. PixelUtils does not use that data to
          inspect the content you enter into a tool.
        </p>
      </section>

      <section id="changes">
        <h2 className="content-title">
          Material changes will be visible here.
        </h2>
        <p className="mt-3">
          If a new tool needs a different processing boundary, analytics
          collects anything more, or advertising is enabled, this page will be
          updated before that change is presented as part of the product. The
          date above identifies the latest published version of this notice.
        </p>
      </section>
    </TrustPageLayout>
  );
}
