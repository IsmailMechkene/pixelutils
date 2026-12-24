"use client";

import { useMemo, useRef, useState } from "react";

import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { Progress } from "@/components/ui/disclosure";
import { Select } from "@/components/ui/select";
import { formatFileSize } from "@/lib/file-tools/format";
import type { FileToolStatus } from "@/lib/file-tools/types";

import { openOlm, OlmError, readXml, type OlmArchive } from "./archive";
import {
  createContactsCsv,
  createVcards,
  readContacts,
  type Contact,
} from "./contacts";
import {
  createMailName,
  createMbox,
  listMessages,
  type ListedMessage,
  type MboxResult,
} from "./export";
import { readMessage, type OlmMessage } from "./message";
import { getRowId, MessageList } from "./message-list";
import { MessageView } from "./message-view";
import { useMailJob } from "./use-mail-job";

const maxArchiveBytes = 100 * 1024 ** 3;
const allFolders = "all";

interface FolderContent {
  readonly messages: readonly ListedMessage[];
  readonly unreadable: number;
}

interface MboxDownload extends MboxResult {
  readonly filename: string;
}

const countEmails = (amount: number) =>
  `${amount.toLocaleString("en")} ${amount === 1 ? "email" : "emails"}`;

function MboxReady({ result }: { result: MboxDownload }) {
  const problems = [
    result.unreadable > 0 &&
      `${countEmails(result.unreadable)} could not be read and are missing.`,
    result.missingFiles > 0 &&
      `${result.missingFiles.toLocaleString("en")} attachments are missing or damaged in the archive, so the emails were saved without them.`,
  ].filter(Boolean);
  return (
    <div className="mt-4">
      <ToolNotice
        title="Your .mbox file is ready"
        tone={problems.length > 0 ? "warning" : "success"}
      >
        <p>
          It holds {countEmails(result.messages)} (
          {formatFileSize(result.blob.size)}). Import it in Thunderbird or Apple
          Mail. {problems.join(" ")}
        </p>
        <div className="mt-3">
          <DownloadButton
            analyticsKind="document"
            data={result.blob}
            filename={result.filename}
            label="Download .mbox"
            tone="primary"
          />
        </div>
      </ToolNotice>
    </div>
  );
}

function ContactsSection({ contacts }: { contacts: readonly Contact[] }) {
  const vcards = useMemo(() => createVcards(contacts), [contacts]);
  const csv = useMemo(() => createContactsCsv(contacts), [contacts]);
  if (contacts.length === 0) return null;
  return (
    <section aria-labelledby="olm-contacts-title">
      <h2 className="content-title" id="olm-contacts-title">
        {contacts.length === 1
          ? "1 contact"
          : `${contacts.length.toLocaleString("en")} contacts`}
      </h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        Use the vCard for iPhone, iCloud, Google Contacts and Outlook, or the
        CSV for Excel.
      </p>
      <div className="mt-3">
        <ToolActions label="Contact actions">
          <DownloadButton
            data={vcards}
            filename="contacts.vcf"
            label="Download vCard"
            mimeType="text/vcard;charset=utf-8"
          />
          <DownloadButton
            data={csv}
            filename="contacts.csv"
            label="Download CSV"
            mimeType="text/csv;charset=utf-8"
          />
        </ToolActions>
      </div>
    </section>
  );
}

// Mailboxes are private, so this tool never records local history.
export default function OlmOpenerWorkspace() {
  const [file, setFile] = useState<File>();
  const [archive, setArchive] = useState<OlmArchive>();
  const [contacts, setContacts] = useState<readonly Contact[]>([]);
  const [folderId, setFolderId] = useState("");
  const [content, setContent] = useState<FolderContent>();
  const [message, setMessage] = useState<OlmMessage>();
  const [mbox, setMbox] = useState<MboxDownload>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const [searchProgress, setSearchProgress] = useState<number>();
  const latestRequest = useRef(0);
  const loadedFolders = useRef(new Map<string, FolderContent>());
  const lastRow = useRef("");
  const job = useMailJob();

  function reset(nextFile?: File) {
    latestRequest.current += 1;
    loadedFolders.current = new Map();
    job.cancel();
    setFile(nextFile);
    setArchive(undefined);
    setContacts([]);
    setFolderId("");
    setContent(undefined);
    setMessage(undefined);
    setMbox(undefined);
    setSearchProgress(undefined);
    setError("");
    setStatus(nextFile ? "processing" : "idle");
    return latestRequest.current;
  }

  function fail(cause: unknown, fallback: string) {
    setError(cause instanceof OlmError ? cause.message : fallback);
    setStatus("error");
  }

  /** The archive stays open when one action in it fails. */
  function clearError() {
    setError("");
    setStatus("success");
  }

  const getFolders = (source: OlmArchive, id: string) =>
    id === allFolders
      ? source.folders
      : source.folders.filter((folder) => folder.id === id);

  async function openFolder(source: OlmArchive, id: string) {
    setFolderId(id);
    setMessage(undefined);
    setMbox(undefined);
    clearError();
    const loaded = loadedFolders.current.get(id);
    setContent(loaded);
    if (loaded) {
      job.cancel();
      return;
    }
    try {
      const next = await job.run("Reading the emails", (options) =>
        listMessages(source, getFolders(source, id), options),
      );
      if (!next) return;
      loadedFolders.current.set(id, next);
      setContent(next);
    } catch (cause) {
      fail(
        cause,
        "The emails could not be read. If the archive is on a USB drive or in a cloud folder, copy it to this device and try again.",
      );
    }
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const next = await openOlm(
        nextFile,
        (share) => {
          if (request === latestRequest.current) {
            setSearchProgress(Math.floor(share * 100));
          }
        },
        () => request === latestRequest.current,
      );
      if (request !== latestRequest.current) return;
      const people = await readContacts(next);
      if (request !== latestRequest.current) return;
      setArchive(next);
      setContacts(people);
      setSearchProgress(undefined);
      setStatus("success");
      const first =
        next.folders.find(({ name }) => /^inbox$/i.test(name)) ??
        next.folders.reduce(
          (fullest, folder) =>
            folder.messages.length > fullest.messages.length ? folder : fullest,
          next.folders[0],
        );
      if (first) await openFolder(next, first.id);
    } catch (cause) {
      if (request !== latestRequest.current) return;
      fail(
        cause,
        "This file could not be read. If it is on a USB drive or in a cloud folder, copy it to this device and try again.",
      );
    }
  }

  async function openMessage(item: ListedMessage) {
    if (!archive) return;
    const request = latestRequest.current;
    lastRow.current = getRowId(item);
    clearError();
    try {
      const next = readMessage(await readXml(archive, item.entry));
      if (request === latestRequest.current) setMessage(next);
    } catch (cause) {
      if (request === latestRequest.current) {
        fail(cause, "This email is damaged and cannot be opened.");
      }
    }
  }

  function closeMessage() {
    setMessage(undefined);
    // Back to the same place in the list, also for the keyboard.
    requestAnimationFrame(() =>
      document.getElementById(lastRow.current)?.focus(),
    );
  }

  async function exportMbox(source: OlmArchive, id: string) {
    setMbox(undefined);
    clearError();
    const folders = getFolders(source, id);
    const name =
      id === allFolders || !folders[0]
        ? (file?.name.replace(/\.olm$/i, "") ?? "")
        : folders[0].name;
    try {
      const result = await job.run("Building the .mbox file", (options) =>
        createMbox(source, folders, options),
      );
      if (result) {
        setMbox({ ...result, filename: createMailName(name, "mbox") });
      }
    } catch (cause) {
      fail(
        cause,
        "The .mbox file could not be built. It may be too large for this browser. Save one folder at a time, or use Chrome or Edge on a computer with enough free disk space.",
      );
    }
  }

  const options = archive
    ? [
        ...(archive.folders.length > 1
          ? [
              {
                value: allFolders,
                label: `All folders (${archive.messageCount.toLocaleString("en")})`,
              },
            ]
          : []),
        ...archive.folders.map(({ id, name, account, messages }) => ({
          value: id,
          label: `${name} (${messages.length.toLocaleString("en")})`,
          ...(account ? { description: account } : {}),
        })),
      ]
    : [];

  return (
    <div>
      <FilePicker
        description="An .olm archive that was exported from Outlook for Mac."
        expectedOutput="Your folders, emails, attachments and contacts, to read or save."
        files={file ? [file] : []}
        label="Choose an .olm file or drop it here"
        maxSizeBytes={maxArchiveBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={
          error ||
          (archive
            ? `Opened an archive with ${countEmails(archive.messageCount)}.`
            : "Looking through the archive. Large files take a moment.")
        }
        progress={searchProgress}
        status={status}
      />

      {archive ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          {archive.damaged ? (
            <ToolNotice title="This archive is damaged" tone="warning">
              Its list of contents is missing or unreadable, often because a
              copy or an export stopped early. The emails below were found one
              by one. Others may be gone.
            </ToolNotice>
          ) : null}
          {message ? (
            <MessageView
              archive={archive}
              message={message}
              onBack={closeMessage}
            />
          ) : null}
          {archive.messageCount > 0 ? (
            // Hidden rather than removed, so the search and scrolling stay.
            <section aria-labelledby="olm-mail-title" hidden={Boolean(message)}>
              <h2 className="content-title" id="olm-mail-title">
                Emails
              </h2>
              <div className="mt-3">
                <Select
                  id="olm-folder"
                  label="Folder"
                  onChange={(id) => openFolder(archive, id)}
                  options={options}
                  value={folderId}
                />
              </div>
              {job.isBusy ? (
                <>
                  <Progress label={job.message} value={job.progress} />
                  <div className="mt-3">
                    <ActionButton icon="x" onClick={job.cancel}>
                      Cancel
                    </ActionButton>
                  </div>
                </>
              ) : (
                <div className="mt-4">
                  <ToolActions label="Folder actions">
                    <ActionButton
                      icon="download"
                      onClick={() => exportMbox(archive, folderId)}
                    >
                      {folderId === allFolders
                        ? "Save all emails (.mbox)"
                        : "Save this folder (.mbox)"}
                    </ActionButton>
                    {content ? null : (
                      <ActionButton
                        onClick={() => openFolder(archive, folderId)}
                      >
                        Show the emails
                      </ActionButton>
                    )}
                  </ToolActions>
                </div>
              )}
              {mbox ? <MboxReady result={mbox} /> : null}
              {content ? (
                <div className="mt-5">
                  {content.unreadable > 0 ? (
                    <p className="mb-3 text-sm text-ink-muted">
                      {countEmails(content.unreadable)} in this selection could
                      not be read.
                    </p>
                  ) : null}
                  <MessageList
                    key={folderId}
                    messages={content.messages}
                    onOpen={openMessage}
                    showFolder={folderId === allFolders}
                  />
                </div>
              ) : null}
            </section>
          ) : null}
          <ContactsSection contacts={contacts} />
          <ToolActions label="Archive actions">
            <ClearButton onClear={() => reset()} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
