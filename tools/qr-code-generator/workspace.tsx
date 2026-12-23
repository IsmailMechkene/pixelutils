"use client";

/* eslint-disable @next/next/no-img-element -- The preview is a generated local data URL, not a network image. */

import { useState } from "react";

import { ActionButton } from "@/components/tool-shell/action-button";
import {
  ClearButton,
  CopyButton,
  DownloadButton,
  SampleButton,
  TextInputPanel,
  ToolActions,
} from "@/components/tool-shell";
import { ColorField } from "@/components/ui/color-field";
import { NumberField } from "@/components/ui/fields";
import { Select } from "@/components/ui/select";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { validateQrOptions, type QrErrorLevel } from "./logic";

const errorLevelOptions = [
  { value: "L", label: "Low" },
  { value: "M", label: "Medium" },
  { value: "Q", label: "Quartile" },
  { value: "H", label: "High" },
] as const;

function dataUrlToBlob(dataUrl: string) {
  const [header = "", encoded = ""] = dataUrl.split(",");
  const mime = header.match(/^data:([^;]+)/)?.[1] ?? "image/png";
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new Blob([bytes], { type: mime });
}

export default function QrCodeGeneratorWorkspace({ slug }: { slug: string }) {
  const [text, setText] = useState("");
  const [size, setSize] = useState(320);
  const [margin, setMargin] = useState(4);
  const [errorLevel, setErrorLevel] = useState<QrErrorLevel>("M");
  const [darkColor, setDarkColor] = useState("#111111");
  const [lightColor, setLightColor] = useState("#ffffff");
  const [imageUrl, setImageUrl] = useState("");
  const [imageBlob, setImageBlob] = useState<Blob>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function generate() {
    setLoading(true);
    setError("");
    setImageUrl("");
    setImageBlob(undefined);
    try {
      const options = validateQrOptions({
        text,
        size,
        margin,
        errorLevel,
        darkColor,
        lightColor,
      });
      const { default: QRCode } = await import("qrcode");
      const url = await QRCode.toDataURL(options.text, {
        width: options.size,
        margin: options.margin,
        errorCorrectionLevel: options.errorLevel,
        color: { dark: options.darkColor, light: options.lightColor },
      });
      setImageUrl(url);
      setImageBlob(dataUrlToBlob(url));
      setError("");
      recordToolHistory(slug, "processed", { sensitive: false });
    } catch (caught) {
      setImageUrl("");
      setImageBlob(undefined);
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      className="workspace-split"
      onSubmit={(event) => {
        event.preventDefault();
        void generate();
      }}
    >
      <div>
        <TextInputPanel
          id="qr-content"
          label="QR code content"
          description="A link, some text, or a Wi-Fi string."
          disabled={loading}
          error={error}
          monospace={false}
          onChange={(value) => {
            setText(value);
            setError("");
          }}
          placeholder="https://example.com"
          rows={5}
          value={text}
        />
        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <NumberField
            disabled={loading}
            label="Size (px)"
            max={1024}
            min={128}
            onChange={(value) =>
              setSize(value === "" ? Number.NaN : Number(value))
            }
            step={64}
            value={size}
          />
          <NumberField
            disabled={loading}
            label="Margin"
            max={10}
            min={0}
            onChange={(value) =>
              setMargin(value === "" ? Number.NaN : Number(value))
            }
            value={margin}
          />
          <Select
            disabled={loading}
            id="qr-error-level"
            label="Error correction"
            onChange={setErrorLevel}
            options={errorLevelOptions}
            value={errorLevel}
          />
          <ColorField
            disabled={loading}
            id="qr-foreground"
            label="Foreground"
            onChange={setDarkColor}
            value={darkColor}
          />
          <ColorField
            disabled={loading}
            id="qr-background"
            label="Background"
            onChange={setLightColor}
            value={lightColor}
          />
        </div>
        <div className="action-bar">
          <ToolActions>
            <ActionButton loading={loading} tone="primary" type="submit">
              {loading ? "Generating…" : "Generate QR code"}
            </ActionButton>
            <SampleButton
              disabled={loading}
              onSample={() => {
                setText("https://example.com/tools");
                setImageUrl("");
                setImageBlob(undefined);
                recordToolHistory(slug, "sampled", { sensitive: false });
              }}
            />
            <ClearButton
              disabled={loading || (!text && !imageUrl)}
              onClear={() => {
                setText("");
                setImageUrl("");
                setImageBlob(undefined);
                setError("");
                recordToolHistory(slug, "cleared", { sensitive: false });
              }}
            />
          </ToolActions>
        </div>
      </div>
      <div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="content-title" id="qr-preview-label">
              QR code preview
            </h3>
            <p
              className="mt-1 text-sm text-ink-muted"
              id="qr-preview-description"
            >
              Scan it once before you share it.
            </p>
          </div>
          <ToolActions label="QR output actions">
            <CopyButton label="Copy content" value={imageUrl ? text : ""} />
            <DownloadButton
              data={imageBlob ?? ""}
              filename="qr-code.png"
              mimeType="image/png"
              onDownloaded={() =>
                recordToolHistory(slug, "downloaded", { sensitive: false })
              }
            />
          </ToolActions>
        </div>
        <div
          aria-describedby="qr-preview-description"
          aria-labelledby="qr-preview-label"
          className="preview-frame mt-3 min-h-80"
          role="region"
        >
          {imageUrl ? (
            <img
              alt="Generated QR code preview"
              className="max-w-full"
              height={size}
              src={imageUrl}
              width={size}
            />
          ) : (
            <p className="text-base text-ink-muted">
              Your QR code will appear here.
            </p>
          )}
        </div>
        <p aria-live="polite" aria-atomic="true" className="sr-only">
          {imageUrl ? "QR code preview generated." : ""}
        </p>
      </div>
    </form>
  );
}
