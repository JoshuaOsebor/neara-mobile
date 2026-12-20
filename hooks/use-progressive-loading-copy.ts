import { useEffect, useMemo, useState } from "react";

type ProgressiveLoadingCopyOptions = {
  active: boolean;
  longDelayMs?: number;
  veryLongDelayMs?: number;
};

const DEFAULT_LONG_DELAY_MS = 7000;
const DEFAULT_VERY_LONG_DELAY_MS = 18000;

export function useProgressiveLoadingCopy({
  active,
  longDelayMs = DEFAULT_LONG_DELAY_MS,
  veryLongDelayMs = DEFAULT_VERY_LONG_DELAY_MS,
}: ProgressiveLoadingCopyOptions) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!active) {
      setStartedAt(null);
      return;
    }

    setStartedAt((current) => current ?? Date.now());
  }, [active]);

  useEffect(() => {
    if (!active || !startedAt) {
      return;
    }

    const interval = setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => clearInterval(interval);
  }, [active, startedAt]);

  const elapsedMs = startedAt ? Math.max(0, now - startedAt) : 0;

  const message = useMemo(() => {
    if (!active || !startedAt) {
      return "";
    }

    if (elapsedMs >= veryLongDelayMs) {
      return "Check your internet connection or try again.";
    }

    if (elapsedMs >= longDelayMs) {
      return "This is taking longer than usual...";
    }

    return "";
  }, [active, elapsedMs, longDelayMs, startedAt, veryLongDelayMs]);

  return {
    elapsedMs,
    message,
    startedAt,
  };
}
