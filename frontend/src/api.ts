// Thin client for the dilovod API. The session lives in an httpOnly cookie:
// the browser sends it by itself, this code never sees it.

export type Role = "admin" | "superchief" | "chief" | "user";
/** ``name`` is «Коваленко О.», or the login when no name was given. */
export type User = { id: number; login: string; name: string; role: Role; role_label: string; rank: string | null };


/** «Мій профіль» (1.8). */
export type Profile = { login: string; last_name: string; first_name: string; rank: string | null; ranks: string[] };





export type ErrorEntry = {
  id: number;
  kind: "api" | "browser";
  kind_label: string;
  message: string;
  detail: string;
  path: string;
  login: string;
  name: string; // «Коваленко О.»; the login itself when there is no name (the admin), 1.6.0
  request_id: string;
  first_at: string;
  last_at: string;
  count: number;
  seen: boolean;
};

export type Attention = {
  errors: number;
  failed_logins: number;
  failed_logins_since: string | null;
  proposals: number; // «Пропозиції» with the стан «Нова» (1.7.0)
};



/** Довідники (ADR-0008): one list per kind; a switched off value stays for old documents. */
export type DictionaryKind = "classification" | "source" | "doc_type" | "resolution" | "result";
export type DictionaryItem = { id: number; kind: DictionaryKind; name: string; active: boolean };

export type ProposalStatus = "new" | "accepted" | "done" | "rejected";
export type Proposal = { id: number; text: string; author: string; created_at: string; status: ProposalStatus; status_label: string };












export type AuditEntry = {
  at: string;
  login: string;
  name: string; // «Коваленко О.»; the login itself when there is no name (the admin), 1.6.0
  ip: string | null;
  user_agent: string;
  action: string;
  action_label: string;
  object: string; // «user:3» — kept for the CSV
  object_label: string;
  details: string;
};

/** An error with the message from the server, ready to show to the person. */
export type UserRow = {
  id: number;
  login: string;
  last_name: string;
  first_name: string;
  rank: string | null; // 1.8
  name: string;
  role: Role;
  role_label: string;
  created_at: string;
  last_login: string | null;
  blocked: boolean;
  blocked_at: string | null;
};

/** «Активні сеанси» (1.6.2): one signed-in browser. */
export type LoginSession = {
  id: number;
  started_at: string;
  last_seen_at: string;
  device: string; // «Edge · Windows»
  ip: string | null;
  current: boolean; // this browser
  ip_changed: boolean; // 1.6.4: a request came from another address (ADR-0036)
  other_ip: string | null; // the last such address; null = «—»
};




export class ApiError extends Error {
  status: number;
  /** 409 (1.5): who changed it meanwhile, when known */
  changedBy: string | null;
  /** 409: it is not there any more — «Оновити» would only take away what was typed */
  gone: boolean;
  constructor(status: number, message: string, changedBy: string | null = null, gone = false) {
    super(message);
    this.status = status;
    this.changedBy = changedBy;
    this.gone = gone;
  }
}



async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: "same-origin", ...init });
  } catch {
    throw new ApiError(0, "Немає зв'язку з сервером. Перевірте мережу і спробуйте ще раз.");
  }
  if (!response.ok) {
    let message = "Щось пішло не так. Спробуйте ще раз.";
    let changedBy: string | null = null;
    let gone = false;
    try {
      const body = await response.json();
      if (typeof body.detail === "string") message = body.detail;
      if (typeof body.changed_by === "string") changedBy = body.changed_by;
      gone = body.gone === true;
    } catch {
      // not JSON: keep the generic message
    }
    if (response.status === 401 && path !== "/api/login" && path !== "/api/me") {
      window.dispatchEvent(new Event("dilovod:session-expired"));
    }
    throw new ApiError(response.status, message, changedBy, gone);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});


export const api = {
  me: () => request<User>("/api/me"),
  appVersion: () => request<{ version: string }>("/api/version"),
  login: (login: string, password: string) =>
    request<User>("/api/login", json({ login, password })),
  logout: () => request<void>("/api/logout", { method: "POST" }),

  audit: (days: number) => request<AuditEntry[]>(`/api/audit?days=${days}`),
  attention: () => request<Attention>("/api/attention"),
  errors: () => request<ErrorEntry[]>("/api/errors"),
  errorsSeen: () => request<void>("/api/errors/seen", { method: "POST" }),
  failedLoginsSeen: () => request<void>("/api/audit/failed-logins/seen", { method: "POST" }),
  sendProposal: (text: string) => request<void>("/api/proposals", json({ text })),
  proposals: () => request<Proposal[]>("/api/proposals"),
  setProposalStatus: (id: number, status: ProposalStatus) =>
    request<Proposal>(`/api/proposals/${id}`, { ...json({ status }), method: "PATCH" }),

  profile: () => request<Profile>("/api/profile"),
  saveProfile: (last_name: string, first_name: string, rank: string | null) =>
    request<Profile>("/api/profile", { ...json({ last_name, first_name, rank }), method: "PATCH" }),
  changeOwnPassword: (current: string, password: string) =>
    request<{ closed: number }>("/api/profile/password", json({ current, password })),

  dictionaryKinds: () => request<{ kind: DictionaryKind; label: string }[]>("/api/dictionaries/kinds"),
  /** ``all``: switched off values too (the admin's page) */
  dictionaries: (all = false) => request<DictionaryItem[]>(`/api/dictionaries${all ? "?all=true" : ""}`),
  addDictionaryItem: (kind: DictionaryKind, name: string) =>
    request<DictionaryItem>("/api/dictionaries", json({ kind, name })),
  changeDictionaryItem: (id: number, change: { name?: string; active?: boolean }) =>
    request<DictionaryItem>(`/api/dictionaries/${id}`, { ...json(change), method: "PATCH" }),

  users: () => request<UserRow[]>("/api/users"),
  createUser: (login: string, password: string, role: Role, last_name: string, first_name: string, rank: string) =>
    request<UserRow>("/api/users", json({ login, password, role, last_name, first_name, rank })),
  updateUser: (userId: number, last_name: string, first_name: string, role: Role, rank: string | null) =>
    request<UserRow>(`/api/users/${userId}`, { ...json({ last_name, first_name, role, rank }), method: "PATCH" }),
  setPassword: (userId: number, password: string) =>
    request<void>(`/api/users/${userId}/password`, json({ password })),
  block: (userId: number) => request<void>(`/api/users/${userId}/block`, { method: "POST" }),
  unblock: (userId: number) => request<void>(`/api/users/${userId}/unblock`, { method: "POST" }),

  /** «Активні сеанси» (1.6.2): without ``userId`` — mine; with it — the admin's view of anybody */
  sessions: (userId?: number) => request<LoginSession[]>(userId ? `/api/users/${userId}/sessions` : "/api/sessions"),
  closeSession: (sessionId: number, userId?: number) =>
    request<void>(userId ? `/api/users/${userId}/sessions/${sessionId}` : `/api/sessions/${sessionId}`, { method: "DELETE" }),
  closeOtherSessions: () => request<{ closed: number }>("/api/sessions/close-others", { method: "POST" }),
  closeAllSessions: (userId: number) => request<{ closed: number }>(`/api/users/${userId}/sessions/close-all`, { method: "POST" }),

};
