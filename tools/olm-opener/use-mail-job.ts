"use client";

import { useEffect, useRef, useState } from "react";

import type { MailJob } from "./export";

/** Runs one long job at a time. A newer job or a cancel ends the last one. */
export function useMailJob() {
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState(0);
  const latestJob = useRef(0);

  useEffect(
    () => () => {
      latestJob.current += 1;
    },
    [],
  );

  function cancel() {
    latestJob.current += 1;
    setMessage("");
  }

  /** Returns nothing when the job was cancelled or replaced. */
  async function run<Result>(
    label: string,
    work: (job: Required<MailJob>) => Promise<Result | undefined>,
  ): Promise<Result | undefined> {
    latestJob.current += 1;
    const id = latestJob.current;
    const isCurrent = () => id === latestJob.current;
    let shown = 0;
    setMessage(label);
    setProgress(0);
    try {
      const result = await work({
        isCurrent,
        report: (share) => {
          const percent = Math.floor(share * 100);
          if (percent === shown || !isCurrent()) return;
          shown = percent;
          setProgress(percent);
        },
      });
      return isCurrent() ? result : undefined;
    } catch (error) {
      if (!isCurrent()) return undefined;
      throw error;
    } finally {
      if (isCurrent()) setMessage("");
    }
  }

  return { message, progress, isBusy: message !== "", run, cancel };
}
