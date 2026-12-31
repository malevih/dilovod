/* The work pages with a fake server: what Дмитро found on 30.12, and docs/contracts/redesign.md. */
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import userEvent from "@testing-library/user-event";
import { Link, Route, RouterProvider, Routes, createMemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, type CaseCard, type Doc, type DocPage, type User } from "../api";
import CalendarPage from "../pages/work/CalendarPage";
import CasesPage from "../pages/work/CasesPage";
import ChiefDesk from "../pages/work/ChiefDesk";
import Registry from "../pages/work/Registry";
import SuperDesk from "../pages/work/SuperDesk";
import WorkerDesk from "../pages/work/WorkerDesk";
import { addDays, dmy, todayIso } from "../lib";
import { Bell } from "./Bell";
import { ConfirmProvider } from "./Confirm";
import { UndoProvider } from "./Undo";

const bondar = { id: 1, name: "Бондар І.", role: "superchief", load: 0 };
const melnyk = { id: 2, name: "Мельник А.", role: "chief", load: 0 };
const koval = { id: 3, name: "Коваль Д.", role: "user", load: 4 };
const tkach = { id: 4, name: "Ткач О.", role: "user", load: 1 };
const doc = (over: Partial<Doc> = {}): Doc => ({
  id: 1, kind: "incoming", number: "1246", doc_date: "2026-12-28", super_deadline: "2099-01-27", addressees: [melnyk], chief: melnyk, executor: koval,
  dept_deadline: null, state: "work", state_label: "В роботі", classification_id: null, summary: "Лист щодо звітності", copy_number: "", sheets: null, note: "",
  done_at: null, resolution_id: null, result_id: null, prepared_id: null, filing: null, urgent: false, summary_editor: null, ...over,
});
const pageOf = (rows: Doc[]): DocPage => ({ rows, counts: { all: rows.length, open: rows.length, today: 0, unassigned: 0, late: 0, work: rows.length, review: 0, closed: 0, prepared: 0 } });
/** As in main.tsx: the data router, the dialogs, the toast. */
const mount = (page: ReactNode, at = "/") =>
  render(<RouterProvider router={createMemoryRouter([{ path: "*", element: <ConfirmProvider><UndoProvider>{page}</UndoProvider></ConfirmProvider> }], { initialEntries: [at] })} />);
const app = (user: object, at = "/") => {
  const me = user as User;
  const Desk = me.role === "chief" ? ChiefDesk : me.role === "user" ? WorkerDesk : SuperDesk;
  return mount(
    <>
      <Bell />
      <Link to="/">Робоче місце</Link>
      <Routes>
        <Route path="/" element={<Desk user={me} />} />
        <Route path="/reiestr" element={<Registry user={me} />} />
      </Routes>
    </>,
    at,
  );
};
const server = (docs: Doc[]) => {
  vi.spyOn(api, "dictionaries").mockResolvedValue([]);
  vi.spyOn(api, "people").mockResolvedValue([bondar, melnyk, koval, tkach] as never);
  vi.spyOn(api, "desk").mockResolvedValue(docs);
  vi.spyOn(api, "documents").mockImplementation(async (f) => pageOf(f.tab === "closed" ? [] : docs));
  vi.spyOn(api, "document").mockImplementation(async (id) => docs.find((d) => d.id === id)!);
  vi.spyOn(api, "history").mockResolvedValue([]);
  vi.spyOn(api, "caseChoices").mockResolvedValue([]);
  vi.spyOn(api, "notifications").mockResolvedValue({ unread: 0, lines: [] });
};
const card = () => within(screen.getByRole("complementary", { name: "Картка документа" }));
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("a failed autosave stops «Виконано»: the document is not closed with the old text", async () => {
  server([doc()]);
  vi.spyOn(api, "fill").mockRejectedValue(new Error("Немає зв'язку"));
  const complete = vi.spyOn(api, "complete").mockResolvedValue(doc({ state: "review" }));
  app(koval);
  const summary = (await screen.findByLabelText(/^Стислий зміст/)) as HTMLInputElement;
  await userEvent.type(summary, " за рік");
  await userEvent.click(screen.getByRole("button", { name: "Виконано" }));
  await waitFor(() => expect(screen.getAllByText(/Немає зв'язку/).length).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 50));
  expect(complete).not.toHaveBeenCalled();
  expect(summary.value).toBe("Лист щодо звітності за рік");
});

it("only the changed field is sent (rule 3)", async () => {
  server([doc()]);
  const fill = vi.spyOn(api, "fill").mockResolvedValue(doc({ sheets: 4 }));
  app(koval);
  await userEvent.type(await screen.findByLabelText("Аркушів"), "4");
  await userEvent.tab();
  await waitFor(() => expect(fill).toHaveBeenCalledWith(1, { sheets: 4 }));
});

it("a change made in another window comes in and does not wipe what one is typing (rule 3)", async () => {
  server([doc()]);
  vi.spyOn(api, "fill").mockResolvedValue(doc());
  app(koval);
  const copy = (await screen.findByLabelText("№ примірника")) as HTMLInputElement;
  await userEvent.type(screen.getByLabelText("Аркушів"), "4");
  // leaving the field brings the document as it is now: another window has changed the зміст meanwhile
  vi.spyOn(api, "document").mockResolvedValue(doc({ sheets: 4, summary: "Лист від Ткача", summary_editor: tkach }));
  await userEvent.type(copy, "7");
  await waitFor(() => expect((screen.getByLabelText(/^Стислий зміст/) as HTMLInputElement).value).toBe("Лист від Ткача"));
  expect(copy.value).toBe("7");
  expect(card().getByText("ред. Ткач О.")).toBeTruthy();
});

it("a начальник sees the зміст of a document in work and what waits for him", async () => {
  server([doc({ state: "review", state_label: "На перевірці" }), doc({ id: 5, number: "1300", summary: "В строк" })]);
  app(melnyk);
  await userEvent.click(await screen.findByText("Лист щодо звітності"));
  expect(card().getByText("Коваль Д. виконав. Перевірте")).toBeTruthy();
  expect(screen.queryByText("В строк")).toBeNull(); // in other hands and in time: not his table's
});

it("the least busy are first; one executor is assigned", async () => {
  server([doc({ state: "unassigned", executor: null, chief: null })]);
  const assign = vi.spyOn(api, "assign").mockResolvedValue(doc({ executor: tkach }));
  app(melnyk);
  await userEvent.click(await screen.findByText("Лист щодо звітності"));
  const names = card().getAllByRole("radio");
  expect(names.map((b) => b.querySelector("b")!.textContent)).toEqual(["Ткач О.", "Коваль Д."]);
  await userEvent.click(names[1]);
  await userEvent.click(names[0]); // changed his mind: the last one picked
  await userEvent.click(card().getByRole("button", { name: "Призначити: Ткач О." }));
  expect(assign).toHaveBeenCalledWith(1, 4, null);
});

it("a remark not sent is not lost by a click on another row", async () => {
  server([doc({ state: "review" }), doc({ id: 5, number: "1300", summary: "Інший", state: "review" })]);
  app(melnyk);
  await userEvent.click(await screen.findByText("Лист щодо звітності"));
  await userEvent.click(card().getByRole("button", { name: "Повернути" }));
  await userEvent.type(card().getByLabelText(/Що виправити/), "перелік");
  await userEvent.click(screen.getByText("Інший"));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Скасувати" }));
  expect((card().getByLabelText(/Що виправити/) as HTMLInputElement).value).toBe("перелік");
});

it("«Терміново» puts the deadline on tomorrow; what is missing is said by the field (rule 9)", async () => {
  server([]);
  const register = vi.spyOn(api, "register").mockResolvedValue(doc());
  app(bondar);
  await userEvent.click(await screen.findByRole("button", { name: /Зареєструвати/ }));
  expect(screen.getByText("Впишіть номер")).toBeTruthy();
  expect(register).not.toHaveBeenCalled();
  await userEvent.type(screen.getByLabelText(/^Вх\. №/), "1251");
  await userEvent.click(screen.getByRole("switch", { name: "Терміново" }));
  expect(screen.getByDisplayValue(dmy(addDays(todayIso(), 1)))).toBeTruthy();
  await userEvent.click(screen.getByRole("combobox", { name: "Кому розписати" }));
  await userEvent.click(screen.getByRole("option", { name: /Коваль/ }));
  expect(screen.queryByRole("option", { name: /Ткач/ })).toBeNull(); // one співробітник is enough
  await userEvent.click(screen.getByRole("button", { name: /Зареєструвати/ }));
  expect(register).toHaveBeenCalledWith(expect.objectContaining({ number: "1251", addressee_ids: [3], urgent: true }));
});

it("«Реєстр»: a person in the address is asked from the server", async () => {
  server([doc()]);
  app(melnyk, "/reiestr?who=3");
  await screen.findByText("Лист щодо звітності");
  expect(api.documents).toHaveBeenCalledWith(expect.objectContaining({ who: 3, kind: "incoming" }), 0, 20);
});

it("a line of the bell opens its document and is read (rule 15)", async () => {
  server([doc()]);
  vi.spyOn(api, "notifications").mockResolvedValue({ unread: 1, lines: [{ id: 9, document_id: 1, number: "1246", title: "Коваль Д. виконав документ", summary: "", at: new Date().toISOString(), read: false }] });
  const read = vi.spyOn(api, "readNotification").mockResolvedValue(undefined);
  app(melnyk);
  await userEvent.click(await screen.findByRole("button", { name: "Сповіщення, непрочитаних 1" }));
  await userEvent.click(screen.getByText("Коваль Д. виконав документ"));
  expect(read).toHaveBeenCalledWith(9);
  await waitFor(() => expect(card().getByRole("heading", { name: "Лист щодо звітності" })).toBeTruthy());
});

/* --- the review of 0.7.0 (31.12) --- */

async function draftForReview() {
  server([doc({ state: "review" }), doc({ id: 5, number: "1300", summary: "Інший", state: "review" })]);
  app(melnyk, "/reiestr");
  await userEvent.click(await screen.findByText("Лист щодо звітності"));
  await userEvent.click(card().getByRole("button", { name: "Повернути" }));
  await userEvent.type(card().getByLabelText(/Що виправити/), "перелік");
}

it("cancel view change keeps the draft visible", async () => {
  await draftForReview();
  await userEvent.click(screen.getByTitle("Дошка"));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", {name:"Скасувати"}));
  expect((screen.queryByLabelText(/Що виправити/) as HTMLInputElement | null)?.value).toBe("перелік");
});

it("selecting the same row twice preserves the unsaved flag", async () => {
  await draftForReview();
  await userEvent.click(within(screen.getByRole("table")).getByText("Лист щодо звітності"));
  await userEvent.click(screen.getByText("Інший"));
  expect(screen.queryByRole("alertdialog")).toBeTruthy();
});

it("a slow previous month cannot overwrite the active month", async () => {
  server([]);
  let release!: (value: Doc[]) => void;
  const delayed = new Promise<Doc[]>(resolve => { release = resolve; });
  const d = doc({ super_deadline: todayIso() });
  const calls = vi.spyOn(api, "calendar").mockResolvedValueOnce([]).mockReturnValueOnce(delayed).mockResolvedValue([d]);
  mount(<CalendarPage user={melnyk as unknown as User}/>);
  await waitFor(() => expect(calls).toHaveBeenCalledTimes(1));
  await userEvent.click(screen.getByRole("button", {name:"Далі"}));
  await waitFor(() => expect(calls).toHaveBeenCalledTimes(2));
  await userEvent.click(screen.getByRole("button", {name:"Цей місяць"}));
  await screen.findByText(d.summary);
  await act(async () => { release([]); await delayed; });
  expect(screen.queryByText(d.summary)).toBeTruthy();
});

it("nothing found: the open document says it is not in the list and can be shown there", async () => {
  server([doc()]);
  app(koval);
  await screen.findByRole("button", { name: "Виконано" });
  expect(screen.queryByText(/немає в списку/)).toBeNull();
  await userEvent.type(screen.getByLabelText("Пошук документа"), "xyz");
  expect(card().getByText(/немає в списку/)).toBeTruthy();
  await userEvent.click(card().getByRole("button", { name: "Показати в списку" }));
  expect(screen.queryByText(/немає в списку/)).toBeNull();
  expect((screen.getByLabelText("Пошук документа") as HTMLInputElement).value).toBe("");
});

it("the board of all kinds has a column for the prepared ones", async () => {
  server([]);
  vi.spyOn(api, "documents").mockImplementation(async (f) => pageOf(f.tab === "prepared" ? [doc({ kind: "prepared", state: "prepared", number: "13/412", summary: "Відповідь" })] : []));
  app(melnyk, "/reiestr?view=board&kind=all");
  expect(await screen.findByText("Відповідь")).toBeTruthy();
  expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(6);
});

it("a card opened from the board leaves the board where it was", async () => {
  server([doc()]);
  app(melnyk, "/reiestr?view=board");
  await userEvent.click((await screen.findAllByRole("button", { name: /Лист щодо звітності/ }))[0]);
  const board = screen.getByRole("heading", { name: /На перевірці/ });
  await userEvent.click(card().getByRole("button", { name: "Закрити картку" }));
  expect(board.isConnected).toBe(true);
});

it("a slow answer about another справа does not hide the open one", async () => {
  server([]);
  const row = (id: number) => ({ id, number: `0${id}-01`, title: `Справа ${id}`, classification_id: null, responsible: koval, waiting: 0, count: 0 });
  vi.spyOn(api, "cases").mockResolvedValue([row(1), row(2)]);
  let late!: (c: CaseCard) => void;
  vi.spyOn(api, "caseCard").mockImplementation((id) => (id === 1 ? new Promise((r) => (late = r)) : Promise.resolve({ ...row(id), entries: [] })));
  mount(<CasesPage user={koval as unknown as User} />);
  await userEvent.click(await screen.findByRole("button", { name: /Справа 2/ }));
  await screen.findByRole("heading", { name: "02-01 Справа 2" });
  await act(async () => late({ ...row(1), entries: [] }));
  expect(screen.queryByRole("heading", { name: "02-01 Справа 2" })).toBeTruthy();
});

it("leaving the page by the menu asks about the unsent remark", async () => {
  await draftForReview();
  await userEvent.click(screen.getByRole("link", { name: "Робоче місце" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Скасувати" }));
  expect((card().getByLabelText(/Що виправити/) as HTMLInputElement).value).toBe("перелік");
  await userEvent.click(screen.getByRole("link", { name: "Робоче місце" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Закрити" }));
  expect(await screen.findByRole("heading", { name: "Робочий стіл" })).toBeTruthy();
});

it("a new document the filter hides is still one click away", async () => {
  server([doc()]);
  const made = doc({ id: 9, number: "1300", summary: "Новий" });
  vi.spyOn(api, "register").mockResolvedValue(made);
  app(bondar);
  await screen.findByText("Лист щодо звітності");
  await userEvent.type(screen.getByLabelText(/Вх. №/), "1300");
  await userEvent.click(screen.getByLabelText("Кому розписати"));
  await userEvent.click(await screen.findByRole("option", { name: /Мельник/ }));
  await userEvent.click(screen.getByRole("button", { name: "Через 10 дн." }));
  await userEvent.click(screen.getByRole("button", { name: /Зареєструвати/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Відкрити № 1300" }));
  expect(card().getByRole("heading", { name: "Новий" })).toBeTruthy();
});

it("the deadline is neither past nor before the document's date", async () => {
  server([doc({ state: "unassigned", executor: null, chief: null, doc_date: addDays(todayIso(), -5), super_deadline: addDays(todayIso(), 5) })]);
  app(bondar);
  const type = async (label: RegExp, days: number) => {
    const box = screen.getByLabelText(label, { selector: "input" });
    await userEvent.clear(box);
    await userEvent.type(box, dmy(addDays(todayIso(), days)));
    await userEvent.tab();
  };
  await type(/^Строк/, -1);
  expect(screen.getByText(`Не раніше ${dmy(todayIso())}`)).toBeTruthy();
  await type(/^Строк/, 3);
  await type(/^Дата/, 4); // the document's date moved past the deadline already picked
  await userEvent.click(screen.getByRole("button", { name: /Зареєструвати/ }));
  expect(screen.getByText(`Не раніше ${dmy(addDays(todayIso(), 4))}`)).toBeTruthy();
});
