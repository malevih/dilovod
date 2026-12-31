/* The work pages with a fake server: what Дмитро found on 30.12, and docs/contracts/redesign.md. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import userEvent from "@testing-library/user-event";
import { Link, Route, RouterProvider, Routes, createMemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, ApiError, type BellLine, type CaseCard, type Doc, type DocPage, type User } from "../api";
import CalendarPage from "../pages/work/CalendarPage";
import CasesPage from "../pages/work/CasesPage";
import ChiefDesk from "../pages/work/ChiefDesk";
import Registry from "../pages/work/Registry";
import SuperDesk from "../pages/work/SuperDesk";
import WorkerDesk from "../pages/work/WorkerDesk";
import { addDays, dmy, todayIso } from "../lib";
import { Bell } from "./Bell";
import { ConfirmProvider } from "./Confirm";
import { Finder } from "./Finder";
import { ShowDocProvider } from "./ShowDoc";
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
    <ShowDocProvider user={me}>
      <Finder user={me} />
      <Bell />
      <Link to="/">Робоче місце</Link>
      <Routes>
        <Route path="/" element={<Desk user={me} />} />
        <Route path="/reiestr" element={<Registry user={me} />} />
      </Routes>
    </ShowDocProvider>,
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
  vi.spyOn(api, "readNotification").mockResolvedValue(undefined);
  vi.spyOn(api, "cases").mockResolvedValue([]);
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

it("«Терміново» offers today for an empty deadline; what is missing is said by the field", async () => {
  server([]);
  const register = vi.spyOn(api, "register").mockResolvedValue(doc());
  app(bondar);
  await userEvent.click(await screen.findByRole("button", { name: /Зареєструвати/ }));
  expect(screen.getByText("Впишіть номер")).toBeTruthy();
  expect(register).not.toHaveBeenCalled();
  await userEvent.type(screen.getByLabelText(/^Вх\. №/), "1251");
  await userEvent.click(screen.getByRole("switch", { name: "Терміново" }));
  expect(screen.getByLabelText(/^Строк/, { selector: "input" })).toHaveProperty("value", dmy(todayIso()));
  await userEvent.click(screen.getByRole("combobox", { name: "Кому розписати" }));
  await userEvent.click(screen.getByRole("option", { name: /Коваль/ }));
  await userEvent.click(screen.getByRole("button", { name: /Зареєструвати/ }));
  expect(register).toHaveBeenCalledWith(expect.objectContaining({ number: "1251", addressee_ids: [3], urgent: true }));
});

it("«Реєстр»: a person in the address is asked from the server", async () => {
  server([doc()]);
  app(melnyk, "/reiestr?who=3");
  await screen.findByText("Лист щодо звітності");
  expect(api.documents).toHaveBeenCalledWith(expect.objectContaining({ who: [3], kind: "incoming" }), 0, 20);
});

/* --- live.md --- */
const line = (over: Partial<BellLine> = {}): BellLine => ({ id: 9, document_id: 1, number: "1246", title: "Коваль Д. виконав документ", summary: "", at: new Date().toISOString(), read: false, level: "", ...over });
const rings = (...lines: BellLine[]) => vi.spyOn(api, "notifications").mockResolvedValue({ unread: lines.filter((l) => !l.read).length, lines });
const openBell = async () => userEvent.click(await screen.findByRole("button", { name: /Сповіщення, непрочитаних [1-9]/ }));
const over = () => within(screen.getByRole("dialog", { name: "Документ" }));

it("a line of the bell opens its document over the page and reads all about it (rules 2, 5)", async () => {
  server([doc()]);
  rings(line());
  app(melnyk);
  await openBell();
  await userEvent.click(screen.getByText("Коваль Д. виконав документ"));
  expect(await over().findByRole("heading", { name: "Лист щодо звітності" })).toBeTruthy();
  expect(api.readNotification).toHaveBeenCalledWith({ document_id: 1 });
  expect(screen.getByRole("heading", { name: "Робочий стіл" })).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Документ" })).toBeNull();
});

it("held under the cursor a line is read; brushed, or lying under a still cursor, it is not (rule 2)", async () => {
  server([doc()]);
  rings(line(), line({ id: 10, title: "Новий документ", level: "urgent" }));
  app(melnyk);
  await openBell();
  const [ordinary, urgent] = screen.getAllByRole("listitem").filter((li) => li.querySelector(".bell-open"));
  const wait = () => act(() => new Promise((r) => setTimeout(r, 1300)));
  const enter = (el: Element, x: number) => fireEvent.pointerEnter(el, { pointerType: "mouse", clientX: x, clientY: 5 });
  enter(ordinary, 40);
  fireEvent.pointerLeave(ordinary);
  await wait();
  fireEvent.pointerMove(ordinary, { clientX: 41, clientY: 5 });
  enter(ordinary, 41); // the list moved, not the mouse
  await wait();
  enter(urgent, 50);
  await wait();
  expect(api.readNotification).not.toHaveBeenCalled();
  fireEvent.pointerLeave(ordinary);
  enter(ordinary, 60);
  await wait();
  expect(api.readNotification).toHaveBeenCalledWith({ id: 9, read: true });
  expect(within(urgent).queryByRole("button", { name: "Позначити прочитаним" })).toBeNull();
}, 10_000);

it("what has just come is said once; an urgent one waits, and goes when read elsewhere (rule 4)", async () => {
  server([doc()]);
  rings(line({ id: 1, read: true }));
  app(melnyk);
  await screen.findByRole("button", { name: "Сповіщення, непрочитаних 0" });
  const again = () => act(async () => void window.dispatchEvent(new Event("focus")));
  rings(line({ id: 2, title: "Нове", level: "urgent" }));
  await again();
  expect(within(await screen.findByRole("alert")).getByText("Нове")).toBeTruthy();
  rings(line({ id: 3, title: "Звичайне" }), line({ id: 2, title: "Нове", level: "urgent" }));
  await again();
  expect(within(screen.getByRole("alert")).getByText("Нове")).toBeTruthy();
  rings(line({ id: 3, title: "Звичайне" }), line({ id: 2, title: "Нове", level: "urgent", read: true }));
  await again();
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

it("Ctrl+K: what waits for him, then a search; Enter opens over the page (rules 6-7)", async () => {
  server([doc({ state: "review", state_label: "На перевірці" }), doc({ id: 5, number: "1300", summary: "В строк" })]);
  app(melnyk);
  await screen.findByRole("heading", { name: "Робочий стіл" });
  await userEvent.keyboard("{Control>}[KeyK]{/Control}");
  const box = within(screen.getByRole("dialog", { name: "Пошук" }));
  expect(await box.findByRole("option", { name: /№ 1246/ })).toBeTruthy();
  expect(box.queryByRole("option", { name: /№ 1300/ })).toBeNull(); // in other hands and in time
  await userEvent.type(box.getByRole("combobox"), "Коваль");
  expect(await box.findByRole("option", { name: /№ 1300/ })).toBeTruthy();
  expect(api.documents).toHaveBeenLastCalledWith({ q: "Коваль", sort: "state" }, 0, 6);
  expect(box.getByRole("option", { name: /Коваль Д\..*4 в роботі/ })).toBeTruthy();
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(await over().findByRole("heading", { name: "В строк" })).toBeTruthy();
});

it("a document that went on to its next стан closes its window (rule 5)", async () => {
  server([doc({ state: "review" })]);
  vi.spyOn(api, "approve").mockResolvedValue(doc({ state: "closed" }));
  app(melnyk, "/reiestr?view=board");
  await userEvent.click((await screen.findAllByRole("button", { name: /Лист щодо звітності/ }))[0]);
  await userEvent.click(over().getByRole("button", { name: /Закрити документ|Прийняти|Перевірено/ }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Документ" })).toBeNull());
});

it("the document the page itself lays on the table is not read by that (rule 2)", async () => {
  server([doc()]);
  app(koval);
  await screen.findByRole("button", { name: "Виконано" });
  expect(api.readNotification).not.toHaveBeenCalled();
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

it("the window over the виконавець's desk has its own fields, not the page's (0.8.0)", async () => {
  server([doc(), doc({ id: 5, number: "1300", summary: "Інший" })]);
  rings(line({ document_id: 5 }));
  app(koval);
  await screen.findByRole("button", { name: "Виконано" });
  await openBell();
  await userEvent.click(screen.getByText("Коваль Д. виконав документ"));
  expect(((await over().findByLabelText(/^Стислий зміст/)) as HTMLInputElement).value).toBe("Інший");
});

/* --- first-trial.md --- */
it("«Терміново» leaves the deadline already picked (rule 3)", async () => {
  server([]);
  app(bondar);
  await userEvent.click(await screen.findByRole("button", { name: "Через 3 дн." }));
  await userEvent.click(screen.getByRole("switch", { name: "Терміново" }));
  expect(screen.getByLabelText(/^Строк/, { selector: "input" })).toHaveProperty("value", dmy(addDays(todayIso(), 3)));
});

it("another співробітник picked takes the place of the first (rule 2)", async () => {
  server([]);
  app(bondar);
  const box = await screen.findByRole("combobox", { name: "Кому розписати" });
  await userEvent.click(box);
  await userEvent.click(await screen.findByRole("option", { name: /Коваль/ }));
  await userEvent.click(box);
  await userEvent.click(screen.getByRole("option", { name: /Ткач/ }));
  expect(within(screen.getByRole("list", { name: "Вибрано: Кому розписати" })).getAllByRole("listitem").map((x) => x.textContent)).toEqual([tkach.name]);
});

it("начальники come first in the list, and one співробітник goes with them (rule 18)", async () => {
  server([]);
  vi.mocked(api.people).mockResolvedValue([koval, melnyk, tkach] as never);
  const register = vi.spyOn(api, "register").mockResolvedValue(doc());
  app(bondar);
  const box = await screen.findByRole("combobox", { name: "Кому розписати" });
  const pick = async (name: RegExp) => (await userEvent.click(box), await userEvent.click(await screen.findByRole("option", { name })));
  await userEvent.click(box);
  expect(within(await screen.findByRole("listbox")).getAllByRole("option").map((x) => x.querySelector("b")!.textContent)).toEqual([melnyk.name, koval.name, tkach.name]);
  await pick(/Коваль/);
  await pick(/Мельник/);
  await pick(/Ткач/); // the виконавець is one: takes the place of Коваль, the начальник stays
  await userEvent.type(screen.getByLabelText(/^Вх\. №/), "1251");
  await userEvent.click(screen.getByRole("button", { name: "Через 3 дн." }));
  await userEvent.click(screen.getByRole("button", { name: /Зареєструвати/ }));
  expect(register).toHaveBeenCalledWith(expect.objectContaining({ addressee_ids: [melnyk.id, tkach.id] }));
});

it("the deadline of a document in work is moved from its card (rule 1)", async () => {
  const open = doc({ super_deadline: addDays(todayIso(), 5), dept_deadline: null });
  server([open]);
  const later = addDays(todayIso(), 10);
  const move = vi.spyOn(api, "moveDeadline").mockResolvedValue({ ...open, super_deadline: later });
  app(bondar, "/reiestr");
  await userEvent.click(await screen.findByText("Лист щодо звітності"));
  await userEvent.click(card().getByRole("button", { name: "Змінити строк" }));
  expect(card().getByRole("button", { name: "Змінити строк" })).toHaveProperty("disabled", true); // nothing changed yet
  await userEvent.click(card().getByRole("button", { name: "Через 10 дн." }));
  await userEvent.click(card().getByRole("button", { name: "Змінити строк" }));
  expect(move).toHaveBeenCalledWith(1, later);
});

it("a начальник moves his відділ's deadline no later than the general one (rule 1)", async () => {
  server([doc({ super_deadline: addDays(todayIso(), 5) })]);
  app(melnyk, "/reiestr");
  await userEvent.click(await screen.findByText("Лист щодо звітності"));
  await userEvent.click(card().getByRole("button", { name: "Змінити строк" }));
  expect(card().getByRole("button", { name: "Через 10 дн." })).toHaveProperty("disabled", true);
});

it("the calendar shows several people, once «Показати» is pressed; Esc closes the day (rules 5, 6)", async () => {
  server([]);
  const due = { super_deadline: todayIso() };
  vi.spyOn(api, "calendar").mockResolvedValue([doc({ ...due, id: 1, number: "11" }), doc({ ...due, id: 2, number: "12", executor: tkach }), doc({ ...due, id: 3, number: "13", executor: melnyk })]);
  mount(<CalendarPage user={bondar as unknown as User} />);
  await screen.findByText("№ 13");
  await userEvent.click(screen.getByRole("button", { name: "Люди: Усі люди" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Коваль Д." }));
  await userEvent.type(screen.getByRole("textbox", { name: "Пошук людини" }), "тка");
  await userEvent.click(screen.getByRole("checkbox", { name: "Ткач О." }));
  expect(screen.getByText("№ 13")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Показати (2)" }));
  expect(screen.queryByText("№ 13")).toBeNull();
  expect(screen.getByRole("button", { name: "Люди: 2 людини" })).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: /: 2 документи/ }));
  expect(screen.getByRole("separator")).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("separator")).toBeNull();
});

it("«Реєстр» says where in the справа the paper is (rule 4)", async () => {
  const filing = { case_id: 1, case_number: "01-07", case_title: "Накази", responsible: koval, volume: 2, sheets: "12-14", location: "in_case", location_label: "У справі" } as Doc["filing"];
  server([doc({ state: "closed", filing }), doc({ id: 2, number: "2", state: "closed", filing: { ...filing!, volume: null, sheets: "" } })]);
  app(bondar, "/reiestr");
  await screen.findAllByText("Лист щодо звітності");
  const [first, second] = screen.getAllByRole("row").slice(1).map((r) => r.textContent);
  expect(first).toContain("01-07 · том 2 · арк. 12-14");
  expect(first).toContain("У справі");
  expect(second).toContain("01-07 · без тому");
});

it("a filed paper is text; the boxes open by «Змінити» and close once saved (rule 9)", async () => {
  server([]);
  const entry = { document_id: 7, number: "77", doc_date: "2026-12-01", summary: "Наказ", volume: 1, sheets: "4-6", location: "in_case", location_label: "У справі" };
  const one = { id: 1, number: "01-07", title: "Накази", classification_id: null, responsible: koval, count: 1, waiting: 0 };
  vi.spyOn(api, "cases").mockResolvedValue([one] as never);
  vi.spyOn(api, "caseCard").mockResolvedValue({ ...one, entries: [entry] } as never);
  const fill = vi.spyOn(api, "fillFiling").mockResolvedValue(undefined as never);
  mount(<CasesPage user={koval as unknown as User} />);
  await screen.findByText("4-6");
  expect(screen.queryByLabelText("Том, № 77")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Змінити, № 77" }));
  await userEvent.type(screen.getByLabelText("Том, № 77"), "9{Escape}");
  expect(fill).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Змінити, № 77" }));
  const volume = screen.getByLabelText("Том, № 77");
  expect(volume).toHaveProperty("value", "1"); // the cancelled «9» is gone
  await userEvent.clear(volume);
  await userEvent.type(volume, "2{Enter}");
  expect(fill).toHaveBeenCalledWith(7, 2, "4-6", "in_case");
  await waitFor(() => expect(screen.queryByLabelText("Том, № 77")).toBeNull());
});

it("a співробітник picked closes the list: it would cover the deadline, and a click there would replace him", async () => {
  server([]);
  app(bondar);
  const box = await screen.findByRole("combobox", { name: "Кому розписати" });
  await userEvent.click(box);
  await userEvent.click(await screen.findByRole("option", { name: /Коваль/ }));
  expect(screen.queryByRole("option", { name: /Ткач/ })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Прибрати Коваль Д." }));
  await userEvent.click(box);
  await userEvent.click(await screen.findByRole("option", { name: /Мельник/ }));
  expect(screen.getByRole("option", { name: /Коваль/ })).toBeTruthy(); // a начальник: the list stays for one more
});

it("a № already in the journal is said by its field, and nothing typed is lost (rule 17)", async () => {
  server([]);
  vi.spyOn(api, "register").mockRejectedValue(new ApiError(409, "№ 1251 уже є в журналі 2026 року: від 28.12.2026"));
  app(bondar);
  const number = await screen.findByLabelText(/^Вх\. №/);
  await userEvent.type(number, "1251");
  await userEvent.click(screen.getByRole("combobox", { name: "Кому розписати" }));
  await userEvent.click(await screen.findByRole("option", { name: /Коваль/ }));
  await userEvent.click(screen.getByRole("button", { name: "Через 3 дн." }));
  await userEvent.click(screen.getByRole("button", { name: /Зареєструвати/ }));
  expect(await screen.findByText(/№ 1251 уже є в журналі/)).toBeTruthy();
  expect(number).toHaveProperty("value", "1251");
  await userEvent.type(number, "2");
  expect(screen.queryByText(/уже є в журналі/)).toBeNull();
});
