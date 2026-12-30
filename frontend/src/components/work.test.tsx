/* The work pages with a fake server: what Дмитро found on 30.12. */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, type Doc, type User } from "../api";
import WorkPage from "../pages/WorkPage";
import { UndoProvider } from "./Undo";

const melnyk = { id: 2, name: "Мельник А.", role: "chief" };
const koval = { id: 3, name: "Коваль Д.", role: "user" };
const doc = (over: Partial<Doc>): Doc => ({
  id: 1, kind: "incoming", number: "1246", doc_date: "2026-12-28", super_deadline: "2027-01-27", addressees: [melnyk], chief: melnyk, executor: koval,
  dept_deadline: null, state: "work", state_label: "В роботі", classification_id: null, summary: "Лист щодо звітності", copy_number: "", sheets: null, note: "",
  done_at: null, resolution_id: null, result_id: null, prepared_id: null, filing: null, urgent: false, ...over,
});
const app = (user: object, at = "/") =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <UndoProvider>
        <Routes>
          <Route path="/" element={<WorkPage key="main" user={user as User} view="main" />} />
          <Route path="/dokumenty" element={<WorkPage key="docs" user={user as User} view="docs" />} />
        </Routes>
      </UndoProvider>
    </MemoryRouter>,
  );
const server = (docs: Doc[]) => {
  vi.spyOn(api, "dictionaries").mockResolvedValue([]);
  vi.spyOn(api, "people").mockResolvedValue([melnyk, koval] as never);
  vi.spyOn(api, "documents").mockResolvedValue(docs);
  vi.spyOn(api, "caseChoices").mockResolvedValue([]);
};
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("a failed autosave stops «Виконано»: the document is not closed with the old text", async () => {
  server([doc({})]);
  vi.spyOn(api, "fill").mockRejectedValue(new Error("Немає зв'язку"));
  const complete = vi.spyOn(api, "complete").mockResolvedValue(doc({ state: "review" }));
  app(koval);
  await userEvent.click(await screen.findByText("Лист щодо звітності"));
  await userEvent.type(screen.getByLabelText("Стислий зміст"), " за рік");
  await userEvent.click(screen.getByRole("button", { name: "Виконано" }));
  await waitFor(() => expect(screen.getAllByText(/Немає зв'язку/).length).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 50));
  expect(complete).not.toHaveBeenCalled();
  expect((screen.getByLabelText("Стислий зміст") as HTMLInputElement).value).toBe("Лист щодо звітності за рік");
});

it("a начальник sees the стислий зміст of a document in work", async () => {
  server([doc({})]);
  app(melnyk, "/dokumenty");
  await userEvent.click(await screen.findByText("Лист щодо звітності"));
  expect(within(screen.getByRole("dialog")).getByText("Лист щодо звітності")).toBeTruthy();
});

it("a click on a person opens «Документи» with only his documents", async () => {
  server([doc({}), doc({ id: 5, number: "1300", summary: "Чужий", executor: { id: 4, name: "Ткач О." } })]);
  app(melnyk);
  await userEvent.click(await screen.findByRole("button", { name: /Коваль Д\./ }));
  expect(await screen.findByRole("heading", { name: "Документи" })).toBeTruthy();
  await screen.findByText("Лист щодо звітності");
  expect(screen.queryByText("Чужий")).toBeNull();
});

it("nothing to assign but something to check: the first page says so, not «Усе розписано»", async () => {
  server([doc({ state: "review", state_label: "На перевірці" })]);
  app(melnyk);
  expect(await screen.findByRole("button", { name: "Перевірити" })).toBeTruthy();
  expect(screen.queryByText(/Усе розписано/)).toBeNull();
});
