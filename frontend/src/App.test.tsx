/* docs/contracts/first-trial.md, rule 15: without a session only /login; after it always the desk. */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { api, ApiError, type User } from "./api";

vi.mock("./components/LiveProvider", () => ({ LiveProvider: (p: { children: unknown }) => p.children }));
vi.mock("./pages/work/SuperDesk", () => ({ default: () => <h1>Стіл</h1> }));
vi.mock("./pages/work/CasesPage", () => ({ default: () => <h1>Сторінка справ</h1> }));
vi.mock("./components/Bell", () => ({ Bell: () => null }));

const bondar = { id: 1, login: "bondar", name: "Бондар І.", role: "superchief", role_label: "суперначальник", reconcile: false } as unknown as User;
const open = (at: string) => {
  const router = createMemoryRouter([{ path: "*", element: <App /> }], { initialEntries: ["/", at] });
  render(<RouterProvider router={router} />);
  return router;
};
const signIn = async () => {
  await userEvent.type(await screen.findByLabelText("Логін"), "bondar");
  await userEvent.type(screen.getByLabelText("Пароль"), "x{Enter}");
};
beforeEach(() => {
  vi.spyOn(api, "login").mockResolvedValue(bondar);
  vi.spyOn(api, "logout").mockResolvedValue(undefined as never);
  vi.spyOn(api, "people").mockResolvedValue([]);
  vi.spyOn(api, "me").mockResolvedValue(bondar);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("no session: any address leads to /login, and the sign-in to the desk", async () => {
  vi.mocked(api.me).mockRejectedValue(new ApiError(401, "Увійдіть"));
  const router = open("/spravy?case=3");
  await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  await signIn();
  expect(await screen.findByText("Стіл")).toBeTruthy();
  expect(router.state.location).toMatchObject({ pathname: "/", search: "" });
});

it("the session ends: /login at once, nothing of the page stays, then the desk and not that page", async () => {
  const router = open("/spravy?case=3");
  await screen.findByText("Сторінка справ");
  act(() => void window.dispatchEvent(new Event("dilovod:session-expired")));
  await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  expect(screen.queryByText("Сторінка справ")).toBeNull();
  await signIn();
  expect(await screen.findByText("Стіл")).toBeTruthy();
  expect(router.state.location.pathname).toBe("/");
});

it("«Вийти» leads to /login; with a session /login leads to the desk", async () => {
  const router = open("/login");
  await screen.findByText("Стіл");
  expect(router.state.location.pathname).toBe("/");
  await userEvent.click(screen.getByRole("button", { name: /Бондар/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: /Вийти/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
});
