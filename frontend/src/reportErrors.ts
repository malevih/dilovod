/* JavaScript errors in someone's browser go to the server log (dilovod.browser). */

let sent = 0;
const LIMIT = 20; // per page load: a broken loop must not flood the log

export function reportError(message: string, stack = "") {
  send(message, stack);
}

function send(message: string, stack = "") {
  if (sent >= LIMIT) return;
  sent += 1;
  const body = JSON.stringify({ message: message.slice(0, 500), stack: stack.slice(0, 4000), page: location.pathname.slice(0, 300) });
  void fetch("/api/client-errors", { method: "POST", headers: { "Content-Type": "application/json" }, body, credentials: "same-origin" }).catch(() => undefined);
}

export function reportErrors() {
  window.addEventListener("error", (e) => send(e.message || "error", e.error instanceof Error ? (e.error.stack ?? "") : ""));
  window.addEventListener("unhandledrejection", (e) => {
    const reason = e.reason;
    // ApiError is already shown to the person and logged by the server
    if (reason && typeof reason === "object" && "status" in reason) return;
    send(reason instanceof Error ? reason.message : String(reason), reason instanceof Error ? (reason.stack ?? "") : "");
  });
}
