import { useEffect, useRef, useState } from "react";

/**
 * Subscribe to a server-sent event stream. EventSource reconnects by itself; we expose whether it is
 * currently connected so the page can say "live" honestly.
 */
export function useLive(url: string | null, event: string, onEvent: (data: unknown) => void): boolean {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!url) return;
    const es = new EventSource(url, { withCredentials: true });
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    const on = (e: MessageEvent) => {
      try {
        handler.current(JSON.parse(e.data as string));
      } catch {
        handler.current(null);
      }
    };
    es.addEventListener(event, on);
    return () => {
      es.removeEventListener(event, on);
      es.close();
      setConnected(false);
    };
  }, [url, event]);

  return connected;
}

/** Calls fn at most once per `ms`, trailing, so a burst of events causes one refetch. */
export function useThrottled(fn: () => void, ms: number): () => void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return useRef(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      fnRef.current();
    }, ms);
  }).current;
}
