import { useCallback, useEffect, useRef, useState } from 'react';

import {
  NotFoundError,
  api,
  type JobStatus,
  type StoredCompanionResponse,
} from '../api/client';

/**
 * Loads a chapter's companion, writing it first if it does not exist yet.
 *
 * A missing companion is not an error state to report — it is work to start.
 * The reader opens a chapter, generation begins immediately, and they watch
 * real progress rather than a spinner. When it lands it is saved forever, so
 * this path runs at most once per chapter for the life of the product.
 *
 * Polling rather than a socket: the whole exchange is a handful of requests
 * over about a minute, and a persistent connection would be more infrastructure
 * than the problem deserves.
 */

const POLL_INTERVAL_MS = 2_500;

export type CompanionState =
  | { status: 'loading' }
  | { status: 'ready'; data: StoredCompanionResponse }
  | { status: 'writing'; job: JobStatus | null }
  | { status: 'error'; error: Error };

export function useCompanion(bookId: string, chapter: number): {
  state: CompanionState;
  retry: () => void;
} {
  const [state, setState] = useState<CompanionState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const cancelled = useRef(false);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    cancelled.current = false;
    let timer: number | undefined;
    setState({ status: 'loading' });

    const finish = (data: StoredCompanionResponse): void => {
      if (!cancelled.current) setState({ status: 'ready', data });
    };

    const poll = async (): Promise<void> => {
      if (cancelled.current) return;

      try {
        const status = await api.companionStatus(bookId, chapter);
        if (cancelled.current) return;

        if (status.ready) {
          finish(await api.companion(bookId, chapter));
          return;
        }

        setState({ status: 'writing', job: status.job });
        if (status.job?.stage === 'failed') return; // stop; the UI offers a retry

        timer = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);
      } catch (error) {
        if (!cancelled.current) {
          setState({
            status: 'error',
            error: error instanceof Error ? error : new Error(String(error)),
          });
        }
      }
    };

    const load = async (): Promise<void> => {
      try {
        finish(await api.companion(bookId, chapter));
      } catch (error) {
        if (cancelled.current) return;

        if (!(error instanceof NotFoundError)) {
          setState({
            status: 'error',
            error: error instanceof Error ? error : new Error(String(error)),
          });
          return;
        }

        // Not written yet — start it and follow along.
        try {
          const started = await api.startCompanion(bookId, chapter);
          if (cancelled.current) return;

          if (started.ready) {
            finish(await api.companion(bookId, chapter));
            return;
          }
          setState({ status: 'writing', job: started.job });
          timer = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);
        } catch (startError) {
          if (!cancelled.current) {
            setState({
              status: 'error',
              error:
                startError instanceof Error ? startError : new Error(String(startError)),
            });
          }
        }
      }
    };

    void load();

    return () => {
      cancelled.current = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [bookId, chapter, attempt]);

  return { state, retry };
}
