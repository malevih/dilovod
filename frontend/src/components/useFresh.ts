/* «Нове» (the blue dot, on some screens a light blue row): marked at once and stays until the
   person either opens it or rests the mouse on it for SEEN_AFTER_MS. Then it fades (FADE_MS)
   and, if the screen says so (`onSeen`), dilovod is told it was read — so it does not come
   back with the next update. Passing over it on the way somewhere else does nothing.

   One hook for every screen (1.5.3): the three copies before it each kept the timer of a
   faded key forever, so a note that became new again could not fade a second time. */
import { useCallback, useEffect, useRef, useState } from "react";

export type FreshState = "fresh" | "fading" | null;

/** How long the mouse rests on «нове» before it counts as read (hover intent, 300–500 ms). */
export const SEEN_AFTER_MS = 500;
const FADE_MS = 900; // matches the CSS transition of .newtag / .new-dot / .fresh rows

export function useFresh(onSeen?: (key: string) => void) {
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [fading, setFading] = useState<Set<string>>(new Set());
  // the latest sets, for handlers created in an older render (no stale «is it new?»)
  const now = useRef({ fresh, fading });
  now.current = { fresh, fading };
  const timers = useRef(new Map<string, number>());
  const seen = useRef(onSeen);
  seen.current = onSeen;

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((t) => window.clearTimeout(t));
  }, []);

  const drop = (set: Set<string>, key: string) => {
    const next = new Set(set);
    next.delete(key);
    return next;
  };

  /** A key marked again starts over: an old timer must not stop it from fading next time. */
  const reset = useCallback((keys: string[]) => {
    for (const key of keys) {
      window.clearTimeout(timers.current.get(key));
      timers.current.delete(key);
    }
    setFading((f) => (keys.some((k) => f.has(k)) ? new Set([...f].filter((k) => !keys.includes(k))) : f));
  }, []);

  const mark = useCallback(
    (keys: string[]) => {
      reset(keys);
      setFresh(new Set(keys));
    },
    [reset],
  );
  /** More became new while the screen is open (a live update): the marked ones stay. */
  const add = useCallback((keys: string[]) => {
    const added = keys.filter((k) => !now.current.fresh.has(k) || now.current.fading.has(k));
    reset(added);
    setFresh((f) => new Set([...f, ...keys]));
  }, [reset]);

  /** The mouse is on it (enter or move: it may already be there when it becomes new). */
  const look = (key: string) => {
    if (!now.current.fresh.has(key) || timers.current.has(key)) return;
    timers.current.set(
      key,
      window.setTimeout(() => {
        setFading((f) => new Set(f).add(key));
        seen.current?.(key);
        timers.current.set(
          key,
          window.setTimeout(() => {
            timers.current.delete(key); // released: if it becomes new again, it can fade again
            setFresh((f) => drop(f, key));
            setFading((f) => drop(f, key));
          }, FADE_MS),
        );
      }, SEEN_AFTER_MS),
    );
  };

  /** The mouse left before SEEN_AFTER_MS: nothing happened. Once fading, it goes on. */
  const away = (key: string) => {
    if (now.current.fading.has(key)) return;
    window.clearTimeout(timers.current.get(key));
    timers.current.delete(key);
  };

  /** Props for the element that carries «нове»: hover and keyboard focus both count. */
  const watch = (key: string) => ({
    onMouseEnter: () => look(key),
    onMouseMove: () => look(key),
    onMouseLeave: () => away(key),
    onFocus: () => look(key),
    onBlur: () => away(key),
  });

  const state = (key: string): FreshState => (fresh.has(key) ? (fading.has(key) ? "fading" : "fresh") : null);

  return { mark, add, look, away, watch, state };
}
