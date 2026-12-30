/* The work pages with a fake server: what Дмитро found on 30.12, and docs/contracts/redesign.md. */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, type Doc, type DocPage, type User } from "../api";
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
  done_at: null, resolution_id: null, result_id: null, prepared_id: null, filing: null, urgent: false, helpers: [], summary_editor: null, ...over,
});
const pageOf = (rows: Doc[]): DocPage => ({ rows, counts: { all: rows.length, open: rows.length, today: 0, unassigned: 0, late: 0, work: rows.length, review: 0, closed: 0, prepared: 0 } });
const app = (user: object, at = "/") => {
  const me = user as User;
  const Desk = me.role === "chief" ? ChiefDesk : me.role === "user" ? WorkerDesk : SuperDesk;
  return render(
    <MemoryRouter initialEntries={[at]}>
      <ConfirmProvider>
        <UndoProvider>
          <Bell />
          <Routes>
            <Route path="/" element={<Desk user={me} />} />
            <Route path="/reiestr" element={<Registry user={me} />} />
          </Routes>
        </UndoProvider>
      </ConfirmProvider>
    </MemoryRouter>,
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

it("only the changed field is sent (rule 4)", async () => {
  server([doc()]);
  const fill = vi.spyOn(api, "fill").mockResolvedValue(doc({ sheets: 4 }));
  app(koval);
  await userEvent.type(await screen.findByLabelText("Аркушів"), "4");
  await userEvent.tab();
  await waitFor(() => expect(fill).toHaveBeenCalledWith(1, { sheets: 4 }));
});

it("a colleague's change comes in and does not wipe what one is typing (rule 4)", async () => {
  server([doc({ helpers: [tkach] })]);
  vi.spyOn(api, "fill").mockResolvedValue(doc());
  app(koval);
  const copy = (await screen.findByLabelText("№ примірника")) as HTMLInputElement;
  await userEvent.type(screen.getByLabelText("Аркушів"), "4");
  // leaving the field brings the document as it is now: Ткач has changed the зміст meanwhile
  vi.spyOn(api, "document").mockResolvedValue(doc({ sheets: 4, summary: "Лист від Ткача", summary_editor: tkach, helpers: [tkach] }));
  await userEvent.type(copy, "7");
  await waitFor(() => expect((screen.getByLabelText(/^Стислий зміст/) as HTMLInputElement).value).toBe("Лист від Ткача"));
  expect(copy.value).toBe("7");
  expect(card().getByText("ред. Ткач О.")).toBeTruthy();
});

it("a помічник fills but has no «Виконано» (rule 1)", async () => {
  server([doc({ executor: koval, helpers: [tkach] })]);
  app(tkach);
  await userEvent.click(await screen.findByRole("button", { name: /Допомагаю/ }));
  expect(await screen.findByLabelText("Аркушів")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Виконано" })).toBeNull();
  expect(screen.getByText("Завершує головний виконавець, Коваль Д.")).toBeTruthy();
});

it("a начальник sees the зміст of a document in work and what waits for him", async () => {
  server([doc({ state: "review", state_label: "На перевірці" }), doc({ id: 5, number: "1300", summary: "В строк" })]);
  app(melnyk);
  await userEvent.click(await screen.findByText("Лист щодо звітності"));
  expect(card().getByText("Коваль Д. виконав. Перевірте")).toBeTruthy();
  expect(screen.queryByText("В строк")).toBeNull(); // in other hands and in time: not his table's
});

it("the least busy are first; the first picked is the main one", async () => {
  server([doc({ state: "unassigned", executor: null, chief: null })]);
  const assign = vi.spyOn(api, "assign").mockResolvedValue(doc({ helpers: [koval] }));
  app(melnyk);
  await userEvent.click(await screen.findByText("Лист щодо звітності"));
  const names = card().getAllByRole("button", { name: /в роботі/ });
  expect(names.map((b) => b.querySelector("b")!.textContent)).toEqual(["Ткач О.", "Коваль Д."]);
  await userEvent.click(names[0]);
  await userEvent.click(card().getByRole("button", { name: /Коваль Д\..*в роботі/ }));
  await userEvent.click(card().getByRole("button", { name: "Призначити" }));
  expect(assign).toHaveBeenCalledWith(1, 4, null, [3]);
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
  await userEvent.click(screen.getByRole("option", { name: /Ткач/ }));
  expect(screen.queryByRole("option", { name: /Мельник/ })).toBeNull(); // not together with начальники
  await userEvent.click(screen.getByRole("button", { name: /Зареєструвати/ }));
  expect(register).toHaveBeenCalledWith(expect.objectContaining({ number: "1251", addressee_ids: [3, 4], urgent: true }));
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
