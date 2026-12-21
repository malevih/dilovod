/* Live updates (1.5, ADR-0032): one EventSource for the whole app. A screen says what it
   listens to with useLive(match, reload) and reloads silently; nothing is shown about it.
   An event is only a hint: the screen asks the API again. */
import { createContext, useContext, useEffect, useRef } from "react";

export type LiveEvent = {
  action: string;
  object?: string;
  actor_id?: number | null;
  own?: boolean; // this person did it (in another tab, or this one)
};

/** Not from the server: the stream came back after a break, events may have been missed. */
export const RESYNC = "resync";
const DEBOUNCE_MS = 300;

export type Listener = (e: LiveEvent) => void;
export type Live = { subscribe: (l: Listener) => () => void; connected: boolean };

/** Filled by LiveProvider (components/LiveProvider.tsx), one for the app. */
export const LiveContext = createContext<Live>({ subscribe: () => () => undefined, connected: false });

/** Is the stream up? Menu numbers poll slowly only while it is not. */
export const useLiveConnected = () => useContext(LiveContext).connected;

/** Call ``reload`` (debounced) when an event matches; after a break always. */
export function useLive(match: (e: LiveEvent) => boolean, reload: () => void) {
  const { subscribe } = useContext(LiveContext);
  const latest = useRef({ match, reload });
  latest.current = { match, reload };
  useEffect(() => {
    let timer: number | undefined;
    const off = subscribe((e) => {
      if (e.action !== RESYNC && !latest.current.match(e)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => latest.current.reload(), DEBOUNCE_MS);
    });
    return () => {
      window.clearTimeout(timer);
      off();
    };
  }, [subscribe]);
}

/** Every event, undebounced (the toasts need each one). */
export function useLiveEvents(on: (e: LiveEvent) => void) {
  const { subscribe } = useContext(LiveContext);
  const latest = useRef(on);
  latest.current = on;
  useEffect(() => subscribe((e) => latest.current(e)), [subscribe]);
}
