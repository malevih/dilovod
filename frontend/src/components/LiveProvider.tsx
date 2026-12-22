/* The one EventSource of the app (1.5, ADR-0032); screens listen through useLive (live.ts). */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LiveContext, RESYNC, type Listener, type Live, type LiveEvent } from "../live";

const SESSION_ENDED = "session_ended"; // from the server to this tab only (1.6.2)
const REOPEN_MS = 15_000; // the stream was closed for good (e.g. 401): try again this often

export function LiveProvider({ children }: { children: ReactNode }) {
  const listeners = useRef(new Set<Listener>());
  const [connected, setConnected] = useState(false);
  const [value] = useState<Omit<Live, "connected">>(() => ({
    subscribe: (l: Listener) => {
      listeners.current.add(l);
      return () => listeners.current.delete(l);
    },
  }));

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    let reopen: number | undefined;
    let broken = false; // there was a break: the next «open» means events may be lost
    const emit = (e: LiveEvent) => listeners.current.forEach((l) => l(e));
    const open = () => {
      source = new EventSource("/api/events");
      source.onopen = () => {
        setConnected(true);
        if (broken) emit({ action: RESYNC });
        broken = false;
      };
      source.onmessage = (m) => {
        try {
          const event = JSON.parse(m.data) as LiveEvent;
          if (event.action === SESSION_ENDED) {
            // «Завершити», idle or the end of the day (1.6.2): the sign-in now, not at the next click
            window.dispatchEvent(new Event("dilovod:session-expired"));
            return;
          }
          emit(event);
        } catch (err) {
          console.error("live: bad event", err);
        }
      };
      source.onerror = () => {
        setConnected(false);
        broken = true;
        // the browser reconnects by itself unless the stream is closed for good
        if (source?.readyState === EventSource.CLOSED) {
          source.close();
          reopen = window.setTimeout(open, REOPEN_MS);
        }
      };
    };
    open();
    return () => {
      window.clearTimeout(reopen);
      source?.close();
    };
  }, []);

  return <LiveContext.Provider value={{ ...value, connected }}>{children}</LiveContext.Provider>;
}

