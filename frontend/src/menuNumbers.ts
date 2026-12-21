/* Numbers in the menu and on the «Адміністрування» tabs: loaded now, on every page change, on a
   matching live event and on a window signal; polled slowly only while the live stream is down
   (ADR-0032). Shared by App (the menu) and AdminHeader (the tabs), 1.7.0. */
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { api, type Attention } from "./api";
import { useLive, useLiveConnected, type LiveEvent } from "./live";

const FALLBACK_POLL_MS = 60_000; // the menu numbers: only while the live stream is down

/** Load now, on every page change, on a matching live event and on ``signal``; poll only
    while the live stream is down (ADR-0032). */
export function useMenuNumber(load: () => void, match: (e: LiveEvent) => boolean, signal: string, on = true) {
  const { pathname } = useLocation();
  const connected = useLiveConnected();
  useEffect(() => {
    if (!on) return;
    load();
    window.addEventListener(signal, load);
    return () => window.removeEventListener(signal, load);
  }, [on, load, signal, pathname]);
  useEffect(() => {
    if (!on || connected) return;
    const timer = window.setInterval(load, FALLBACK_POLL_MS);
    return () => window.clearInterval(timer);
  }, [on, connected, load]);
  useLive(match, () => on && load());
}

const ATTENTION_ACTIONS = new Set(["error_logged", "login_failed", "login_locked", "proposal_sent", "proposal_changed"]);

/** Admin badges: new errors of the program, failed logins nobody has looked at, new proposals. */
export function useAttention(admin: boolean) {
  const [attention, setAttention] = useState<Attention>({ errors: 0, failed_logins: 0, failed_logins_since: null, proposals: 0 });
  const load = useCallback(() => {
    api.attention().then(setAttention, () => undefined);
  }, []);
  useMenuNumber(load, (e) => ATTENTION_ACTIONS.has(e.action), "dilovod:attention", admin);
  return attention;
}

