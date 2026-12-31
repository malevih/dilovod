/* What a form needs once (stage1-shell.md, rules 8–9): what changed since it opened, and a
   request that cannot be sent twice. */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type DictionaryItem, type PersonPick } from "../api";
import { message } from "../lib";
import { useLive } from "../live";
import { useUndo } from "./Undo";

/** Values and whether they differ from the ones the form opened with (typed and erased = not changed). */
export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [start, setStart] = useState(initial);
  const [values, setValues] = useState(initial);
  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => setValues((v) => ({ ...v, [key]: value })), []);
  const dirty = JSON.stringify(values) !== JSON.stringify(start);
  const reset = useCallback((next: T) => {
    setStart(next);
    setValues(next);
  }, []);
  /** The same thing came again from the server: what is not touched here follows it, what one has
   *  typed stays. Compared inside the update: a letter typed at this very moment is not lost. */
  const merge = useCallback((before: T, now: T) => {
    setStart(now);
    setValues((v) => Object.fromEntries(Object.keys(now).map((k) => [k, v[k] === before[k] ? now[k] : v[k]])) as T);
  }, []);
  return { values, set, dirty, reset, merge };
}

/** One request at a time: a second click while busy does nothing; the error stays by the action. */
export function useAction() {
  const running = useRef(false); // a ref, not state: two clicks in one frame both see the old state
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async <R,>(call: () => Promise<R>): Promise<R | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      return await call();
    } catch (e) {
      setError(message(e));
      return undefined;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}

/** Saves when one leaves a field (stage2-roles.md, rules 6–7): only what differs from the last
 *  saved values, so leaving an untouched field sends nothing. ``save`` also gets the values that
 *  are on the server, to send only what changed. Saves go one after another, in order: leaving two
 *  fields quickly loses neither. commit() says whether the values are on the server: an action
 *  after it («Виконано») must not go on with the old ones. */
/** Signed in again over the page (App.tsx): what could not be saved is tried again. */
export const SESSION_BACK = "dilovod:session-back";

export function useAutosave<T>(values: T, save: (values: T, onServer: T) => Promise<unknown>) {
  const asked = useRef(JSON.stringify(values)); // the last values given to save()
  const server = useRef(values);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const [error, setError] = useState("");
  const commit = useCallback(
    (next: T = values) => {
      const text = JSON.stringify(next);
      if (text === asked.current) return queue.current;
      asked.current = text;
      queue.current = queue.current
        .then(() => save(next, server.current))
        .then(
          () => {
            server.current = next;
            setError("");
            return true;
          },
          (e) => {
            asked.current = ""; // not saved: the next leave tries again
            setError(message(e));
            return false;
          },
        );
      return queue.current;
    },
    [values, save],
  );
  /** ``fresh``: what the server has now; the values on the screen that differ stay unsaved. */
  const reset = useCallback((fresh: T) => {
    asked.current = JSON.stringify(fresh);
    server.current = fresh;
  }, []);
  // read while rendering on purpose: the card asks before closing only while something is unsaved
  const unsaved = JSON.stringify(values) !== asked.current;
  return { commit, reset, error, unsaved };
}

/** A document was changed in the window over the page: the page under it asks again. */
export const DOC_CHANGED = "dilovod:doc-changed";

/** The page's data: now (unless ``now`` is false: the page asks itself), when one comes back to the window, and when the bell rings. */
export function useFresh(load: () => unknown, now = true) {
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    if (now) latest.current();
    const back = () => void latest.current();
    window.addEventListener("focus", back);
    window.addEventListener(DOC_CHANGED, back);
    return () => {
      window.removeEventListener("focus", back);
      window.removeEventListener(DOC_CHANGED, back);
    };
  }, [now]);
  useLive((e) => e.action === "notified", () => void latest.current());
}

/** Only the newest question counts: an answer (or a failure) that comes after a newer question was
 *  asked is thrown away. */
export function useNewest() {
  const newest = useRef(0);
  return useCallback(async <T>(ask: Promise<T>, then: (answer: T) => void, failed: (text: string) => void) => {
    const mine = ++newest.current;
    try {
      const answer = await ask;
      if (mine === newest.current) then(answer);
    } catch (e) {
      if (mine === newest.current) failed(message(e));
    }
  }, []);
}

/** Whom and what one can pick; empty until loaded. */
export function useOffice() {
  const [office, setOffice] = useState<{ people: PersonPick[]; items: DictionaryItem[] }>({ people: [], items: [] });
  const { say } = useUndo();
  const load = () =>
    Promise.all([api.people(), api.dictionaries()]).then(
      ([people, items]) => setOffice({ people, items }),
      (e) => say(message(e)),
    );
  useFresh(load);
  return { ...office, reload: load };
}
