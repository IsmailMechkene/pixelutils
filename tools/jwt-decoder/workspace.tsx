"use client";

import { useState } from "react";

import { ActionButton } from "@/components/tool-shell/action-button";
import {
  ClearButton,
  CopyButton,
  SampleButton,
  TextInputPanel,
  TextOutputPanel,
  ToolActions,
  ToolNotice,
} from "@/components/tool-shell";

import { decodeJwt } from "./logic";

export default function JwtDecoderWorkspace() {
  const [input, setInput] = useState("");
  const [header, setHeader] = useState("");
  const [payload, setPayload] = useState("");
  const [signaturePresent, setSignaturePresent] = useState(false);
  const [error, setError] = useState("");

  function decode() {
    const result = decodeJwt(input);
    if (!result.ok) {
      setError(result.error);
      setHeader("");
      setPayload("");
      setSignaturePresent(false);
      return;
    }
    setHeader(result.header);
    setPayload(result.payload);
    setSignaturePresent(Boolean(result.signature));
    setError("");
  }
  function clear() {
    setInput("");
    setHeader("");
    setPayload("");
    setSignaturePresent(false);
    setError("");
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        decode();
      }}
    >
      <ToolNotice title="Decoding does not verify the signature" tone="warning">
        Treat every claim as untrusted until a trusted system has checked the
        token.
      </ToolNotice>
      <div className="mt-5">
        <TextInputPanel
          id="jwt-input"
          label="JWT"
          description="The token stays in memory and is never saved."
          error={error}
          onChange={(value) => {
            setInput(value);
            setError("");
          }}
          placeholder="eyJhbGciOi…"
          rows={6}
          value={input}
        />
      </div>
      <div className="action-bar">
        <ToolActions>
          <ActionButton disabled={!input} tone="primary" type="submit">
            Decode JWT
          </ActionButton>
          <SampleButton
            label="Sample"
            onSample={() => {
              setInput(
                "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkZW1vLXVzZXIiLCJyb2xlIjoicmVhZGVyIn0.not-a-real-signature",
              );
              setHeader("");
              setPayload("");
              setSignaturePresent(false);
              setError("");
            }}
          />
          <ClearButton disabled={!input && !header} onClear={clear} />
        </ToolActions>
      </div>
      <div className="workspace-split mt-8">
        <TextOutputPanel
          id="jwt-header"
          label="Header"
          value={header}
          actions={<CopyButton label="Copy header" value={header} />}
        />
        <TextOutputPanel
          id="jwt-payload"
          label="Payload"
          value={payload}
          actions={<CopyButton label="Copy payload" value={payload} />}
        />
      </div>
      {signaturePresent ? (
        <p className="mt-4 text-sm text-ink-muted">
          A signature segment is present, but PixelUtils has not verified it.
        </p>
      ) : null}
    </form>
  );
}
