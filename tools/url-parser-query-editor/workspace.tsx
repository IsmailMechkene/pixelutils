"use client";

import { useState } from "react";

import {
  ActionButton,
  ClearButton,
  CopyButton,
  ErrorMessage,
  SampleButton,
  TextOutputPanel,
  ToolActions,
} from "@/components/tool-shell";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { IconButton } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import {
  buildUrl,
  moveQueryParameter,
  parseUrl,
  type ParsedUrl,
  type QueryParameter,
} from "./logic";

const sampleUrl =
  "https://example.com/search?tag=design&tag=tools&q=coffee%20and%20tea#results";

export default function UrlParserQueryEditorWorkspace({
  slug,
}: {
  slug: string;
}) {
  const [input, setInput] = useState("");
  const [parsed, setParsed] = useState<ParsedUrl>();
  const [query, setQuery] = useState<QueryParameter[]>([]);
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  function parseInput() {
    const result = parseUrl(input);
    if (!result.ok) {
      setError(result.error);
      setParsed(undefined);
      setQuery([]);
      setOutput("");
      return;
    }
    setError("");
    setParsed(result.value);
    setQuery([...result.value.query]);
    setOutput("");
    recordToolHistory(slug, "processed", { sensitive: false });
  }

  function changeQuery(nextQuery: QueryParameter[]) {
    setQuery(nextQuery);
    setOutput("");
  }

  function rebuild() {
    const result = buildUrl(input, query);
    if (!result.ok || !result.output) {
      setError(result.ok ? "The URL could not be rebuilt." : result.error);
      return;
    }
    setInput(result.output);
    setParsed(result.value);
    setQuery([...result.value.query]);
    setOutput(result.output);
    setError("");
    recordToolHistory(slug, "processed", { sensitive: false });
  }

  function clearAll() {
    setInput("");
    setParsed(undefined);
    setQuery([]);
    setOutput("");
    setError("");
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        parseInput();
      }}
    >
      <TextField
        errorId={error ? "url-parser-error" : undefined}
        id="url-parser-input"
        inputMode="url"
        label="Full URL"
        onChange={(value) => {
          setInput(value);
          setError("");
        }}
        placeholder="https://example.com/search?tag=tools"
        spellCheck={false}
        value={input}
      />
      {error ? (
        <div className="mt-3">
          <ErrorMessage id="url-parser-error" message={error} />
        </div>
      ) : null}
      <div className="action-bar">
        <ToolActions label="URL parser actions">
          <ActionButton tone="primary" type="submit">
            Parse URL
          </ActionButton>
          <SampleButton
            onSample={() => {
              setInput(sampleUrl);
              setParsed(undefined);
              setQuery([]);
              setOutput("");
              setError("");
            }}
          />
          <ClearButton disabled={!input && !parsed} onClear={clearAll} />
        </ToolActions>
      </div>

      {parsed ? (
        <section aria-labelledby="url-components-title" className="mt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="content-title" id="url-components-title">
              URL components
            </h2>
            <p className="text-sm text-ink-muted">
              {query.length}{" "}
              {query.length === 1 ? "query parameter" : "query parameters"}
            </p>
          </div>
          {parsed.hasCredentials ? (
            <div className="mt-3">
              <ToolNotice title="Credentials detected" tone="warning">
                This URL includes credentials. Treat it as sensitive and avoid
                sharing or copying it into logs.
              </ToolNotice>
            </div>
          ) : null}
          <dl className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Protocol", parsed.protocol],
              ["Host", parsed.host],
              ["Hostname", parsed.hostname],
              ["Port", parsed.port || "Default"],
              ["Path", parsed.path],
              ["Fragment", parsed.hash || "None"],
            ].map(([label, value]) => (
              <div className="rounded-control bg-canvas px-4 py-3" key={label}>
                <dt className="text-sm text-ink-muted">{label}</dt>
                <dd className="text-base font-medium wrap-anywhere">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {parsed ? (
        <section
          aria-labelledby="query-editor-title"
          className="inset-panel mt-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="content-title" id="query-editor-title">
              Query string editor
            </h2>
            <ActionButton
              icon="plus"
              onClick={() => changeQuery([...query, { key: "", value: "" }])}
              tone="panel"
            >
              Add parameter
            </ActionButton>
          </div>
          <p className="mt-1 text-sm leading-6 text-ink-muted">
            Order and repeated keys are kept. Special characters are encoded for
            you.
          </p>
          <div className="mt-4 grid gap-3">
            {query.length ? (
              query.map((parameter, index) => (
                <div className="flex flex-wrap items-center gap-2" key={index}>
                  {(["key", "value"] as const).map((part) => (
                    <TextField
                      className="min-w-32 flex-1"
                      hideLabel
                      key={part}
                      label={`Query parameter ${index + 1} ${part}`}
                      onChange={(value) =>
                        changeQuery(
                          query.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, [part]: value }
                              : item,
                          ),
                        )
                      }
                      placeholder={part === "key" ? "Key" : "Value"}
                      value={parameter[part]}
                    />
                  ))}
                  <div className="flex">
                    <IconButton
                      disabled={index === 0}
                      icon="arrow-up"
                      label={`Move parameter ${index + 1} up`}
                      onClick={() =>
                        changeQuery(moveQueryParameter(query, index, index - 1))
                      }
                      tone="quiet"
                    />
                    <IconButton
                      disabled={index === query.length - 1}
                      icon="arrow-down"
                      label={`Move parameter ${index + 1} down`}
                      onClick={() =>
                        changeQuery(moveQueryParameter(query, index, index + 1))
                      }
                      tone="quiet"
                    />
                    <IconButton
                      icon="x"
                      label={`Remove parameter ${index + 1}`}
                      onClick={() =>
                        changeQuery(
                          query.filter((_, itemIndex) => itemIndex !== index),
                        )
                      }
                      tone="quiet"
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="text-base text-ink-muted">
                This URL has no query parameters. Add one to build a query
                string.
              </p>
            )}
          </div>
          <div className="action-bar">
            <ToolActions label="Query editor actions">
              <ActionButton onClick={rebuild} tone="primary" type="button">
                Rebuild URL
              </ActionButton>
            </ToolActions>
          </div>
        </section>
      ) : null}
      {output ? (
        <div className="mt-6">
          <TextOutputPanel
            actions={<CopyButton value={output} />}
            id="rebuilt-url-output"
            label="Rebuilt URL"
            value={output}
          />
        </div>
      ) : null}
    </form>
  );
}
