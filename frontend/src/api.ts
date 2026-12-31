// Thin client for the dilovod API. The session lives in an httpOnly cookie:
// the browser sends it by itself, this code never sees it.

export type Role = "admin" | "superchief" | "chief" | "user";
/** ``name`` is «Коваленко О.», or the login when no name was given. */
export type User = { id: number; login: string; name: string; role: Role; role_label: string; rank: string | null; reconcile?: boolean };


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
export type DictionaryKind = "classification" | "resolution" | "result";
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
  chief_id: number | null; // whose підлеглий (prepared-and-cases, rule 1)
  reconcile_all: boolean; // «Звірка» of everything (stages4-7.md, rule 13)
  reconcile_chief_id: number | null; // «Звірка» of this начальник's відділ
};

/** Documents (docs/contracts/two-chiefs.md, prepared-and-cases.md). */
export type Person = { id: number; name: string };
/** ``load``: documents «В роботі»; the server says it only to начальники */
export type PersonPick = Person & { role: Role; load: number };
export type DocState = "unassigned" | "work" | "review" | "closed" | "prepared";
/** The actions «Скасувати» undoes (backend application/documents.py UNDOABLE). */
export type UndoAction = "document_registered" | "document_assigned" | "document_completed" | "document_approved" | "document_returned" | "document_deadline" | "document_filed" | "filing_changed";
export type Location = "in_case" | "withdrawn" | "transferred" | "destroyed";
export type Filing = {
  case_id: number;
  case_number: string;
  case_title: string;
  responsible: Person;
  volume: number | null; // null: «—», the відповідальний has not filled it
  sheets: string;
  location: Location;
  location_label: string;
};
export type Doc = {
  id: number;
  kind: "incoming" | "prepared";
  number: string;
  doc_date: string;
  super_deadline: string;
  addressees: Person[];
  chief: Person | null;
  executor: Person | null;
  dept_deadline: string | null;
  state: DocState;
  state_label: string;
  classification_id: number | null;
  summary: string;
  copy_number: string;
  sheets: number | null;
  note: string;
  done_at: string | null;
  resolution_id: number | null;
  result_id: number | null;
  prepared_id: number | null;
  filing: Filing | null;
  urgent: boolean; // «Терміново» (stages4-7.md, rules 1–3)
  summary_editor: Person | null; // «ред.» (rule 5)
};
/** «Реєстр» (redesign.md, rules 7–8): the server searches, sorts and pages. */
/** «Помилки»: the state of the server; ``panel`` is what the panel on it wrote last. */
export type ServerState = {
  version: string;
  started_at: string;
  database_bytes: number;
  panel: { updated_at: string; last_backup_at: string | null; backups: number; disk: string; disk_free_bytes: number | null } | null;
};
export type DocTab = "all" | "open" | "today" | "unassigned" | "late" | "work" | "review" | "closed" | "prepared";
export type DocSort = "state" | "number" | "date" | "summary" | "who" | "due" | "case";
export type DocFilter = { kind?: Doc["kind"]; tab?: DocTab; q?: string; who?: number[]; start?: string; end?: string; sort?: DocSort; desc?: boolean };
export type DocPage = { rows: Doc[]; counts: Record<DocTab, number> };
export type Load = { person: Person; work: number; late: number; review: number; closed: number; on_time: number };
export type HistoryLine = { at: string; name: string; label: string; details: string };
export type BellLine = { id: number; document_id: number; number: string; title: string; summary: string; at: string; read: boolean; /** both red; "" — ordinary */ level: "urgent" | "late" | "" };
const query = (f: Record<string, unknown>) => new URLSearchParams(Object.entries(f).flatMap(([k, v]) => (v === undefined || v === "" || v === null ? [] : Array.isArray(v) ? v.map((x) => [k, String(x)]) : [[k, String(v)]])));
/** The same filter as a file. */
export const documentsFile = (f: DocFilter) => `/api/documents.xlsx?${query(f)}`;
export type DocFields = {
  classification_id: number | null;
  summary: string;
  copy_number: string;
  sheets: number | null;
  result_id: number | null;
  prepared_id: number | null;
};
type PreparedFields = Partial<Omit<DocFields, "result_id" | "prepared_id">>;
export type CaseRow = {
  id: number;
  number: string;
  title: string;
  classification_id: number | null;
  responsible: Person;
  waiting: number;
  count: number;
};
export type CaseEntry = {
  document_id: number;
  number: string;
  doc_date: string;
  volume: number | null;
  sheets: string;
  location: Location;
  location_label: string;
  summary: string | null; // null: he may not see the document itself
};
export type CaseCard = CaseRow & { entries: CaseEntry[] };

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



const NO_SERVER = "Немає зв'язку з сервером. Перевірте мережу і спробуйте ще раз.";
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: "same-origin", ...init });
  } catch {
    throw new ApiError(0, NO_SERVER);
  }
  if (response.status >= 502 && response.status <= 504) throw new ApiError(0, NO_SERVER); // Caddy answers, the program is starting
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


/** «Статистика» (stages4-7.md, rules 9–12). */
export type Stats = {
  incoming: number;
  prepared: number;
  closed: number;
  people: { person: Person; received: number; on_time: number; late: number; overdue: number }[];
  results: { name: string; count: number }[];
};
/** «Звірка» (stages4-7.md, rules 13–16). */
export type Mark = { found: boolean; comment: string; by: string; at: string };
export type ReconcileRow = { document: Doc; mark: Mark | null };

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
  setUserChief: (userId: number, chief_id: number | null) =>
    request<UserRow>(`/api/users/${userId}/chief`, { ...json({ chief_id }), method: "PUT" }),

  people: () => request<PersonPick[]>("/api/people"),
  documents: (filter: DocFilter, page = 0, per = 20) => request<DocPage>(`/api/documents?${query({ ...filter, page, per })}`),
  desk: () => request<Doc[]>("/api/desk"),
  workload: (start?: string, end?: string) => request<Load[]>(`/api/workload?${query({ start, end })}`),
  history: (id: number) => request<HistoryLine[]>(`/api/documents/${id}/history`),
  notifications: () => request<{ unread: number; lines: BellLine[] }>("/api/notifications"),
  /** one line, everything about one document, or ({}) all but the urgent ones */
  readNotification: (what: { id?: number; document_id?: number; read?: boolean }) => request<void>("/api/notifications/read", json(what)),
  document: (id: number) => request<Doc>(`/api/documents/${id}`),
  register: (body: { number: string; doc_date: string; resolution_id: number | null; super_deadline: string; addressee_ids: number[]; urgent: boolean; summary: string }) =>
    request<Doc>("/api/documents", json(body)),
  createPrepared: (body: { number: string; doc_date: string; chief_id: number } & PreparedFields) =>
    request<Doc>("/api/prepared", json(body)),
  editPrepared: (id: number, body: { doc_date: string; chief_id: number } & PreparedFields) =>
    request<Doc>(`/api/prepared/${id}`, { ...json(body), method: "PUT" }),
  /** «Виконаю сам»: one's own id */
  assign: (id: number, executor_id: number, dept_deadline: string | null) =>
    request<Doc>(`/api/documents/${id}/assign`, json({ executor_id, dept_deadline })),
  reassign: (id: number, executor_id: number, dept_deadline: string | null) =>
    request<Doc>(`/api/documents/${id}/reassign`, json({ executor_id, dept_deadline })),
  /** only the changed fields: another person may be filling the rest (redesign.md, rule 4) */
  fill: (id: number, fields: Partial<DocFields>) =>
    request<Doc>(`/api/documents/${id}/fields`, { ...json(fields), method: "PUT" }),
  complete: (id: number) => request<Doc>(`/api/documents/${id}/complete`, { method: "POST" }),
  approve: (id: number) => request<Doc>(`/api/documents/${id}/approve`, { method: "POST" }),
  sendBack: (id: number, text: string) => request<Doc>(`/api/documents/${id}/return`, json({ text })),
  reopen: (id: number, text: string) => request<Doc>(`/api/documents/${id}/reopen`, json({ text })),
  fileDocument: (id: number, body: { case_id?: number; number?: string; title?: string; classification_id?: number | null }) =>
    request<Doc>(`/api/documents/${id}/case`, { ...json(body), method: "PUT" }),
  fillFiling: (id: number, volume: number | null, sheets: string, location: Location) =>
    request<void>(`/api/documents/${id}/filing`, { ...json({ volume, sheets, location }), method: "PUT" }),
  /** «Скасувати» (stage2-roles.md): null — the undone action was the registration, the document is gone. */
  undo: (id: number, action: UndoAction) => request<Doc | undefined>(`/api/documents/${id}/undo`, json({ action })).then((d) => d ?? null),
  markUrgent: (id: number, urgent: boolean) => request<Doc>(`/api/documents/${id}/urgent`, { ...json({ urgent }), method: "PUT" }),
  moveDeadline: (id: number, deadline: string) => request<Doc>(`/api/documents/${id}/deadline`, { ...json({ deadline }), method: "PUT" }),
  server: () => request<ServerState>("/api/server"),
  calendar: (start: string, end: string) => request<Doc[]>(`/api/calendar?start=${start}&end=${end}`),
  stats: (start: string, end: string) => request<Stats>(`/api/stats?start=${start}&end=${end}`),
  reconcile: () => request<ReconcileRow[]>("/api/reconcile"),
  mark: (id: number, found: boolean, comment = "") => request<Mark>(`/api/reconcile/${id}`, { ...json({ found, comment }), method: "PUT" }),
  setReconcile: (userId: number, everything: boolean, chief_id: number | null) =>
    request<UserRow>(`/api/users/${userId}/reconcile`, { ...json({ everything, chief_id }), method: "PUT" }),
  cases: () => request<CaseRow[]>("/api/cases"),
  startCase: (number: string, title: string, responsible_id: number | null) =>
    request<CaseCard>("/api/cases", json({ number, title, responsible_id })),
  caseChoices: () => request<{ id: number; number: string; title: string }[]>("/api/cases/choices"),
  caseCard: (id: number) => request<CaseCard>(`/api/cases/${id}`),
  setResponsible: (id: number, user_id: number) =>
    request<CaseCard>(`/api/cases/${id}/responsible`, { ...json({ user_id }), method: "PUT" }),

  closeAllSessions: (userId: number) => request<{ closed: number }>(`/api/users/${userId}/sessions/close-all`, { method: "POST" }),

};
