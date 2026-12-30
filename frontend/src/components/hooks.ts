/* What a form needs once (stage1-shell.md, rules 8–9): what changed since it opened, and a
   request that cannot be sent twice. */
import { useCallback, useRef, useState } from "react";
import { message } from "../lib";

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
  return { values, set, dirty, reset };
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
