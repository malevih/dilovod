/* Checks of docs/contracts/stage1-shell.md: one test per rule that can break in code. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LoginPage from "../pages/LoginPage";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { maskDmy, pageWindow, parseDmy } from "../lib";
import { DataTable } from "./DataTable";
import { DateField, NumberField, TextField } from "./form";
import { useAction, useAutosave, useForm } from "./hooks";
import { Modal } from "./ui";

afterEach(cleanup);

function Form({ onClose }: { onClose: () => void }) {
  const form = useForm({ number: "" });
  return (
    <Modal title="Зареєструвати" onClose={onClose} dirty={form.dirty}>
      <TextField aria-label="Вх. №" value={form.values.number} onChange={(v) => form.set("number", v)} />
    </Modal>
  );
}

describe("rule 8: a modal asks only when something changed", () => {
  it("the question is a dialog in front; Esc there keeps the form", async () => {
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    await userEvent.type(screen.getByLabelText("Вх. №"), "1");
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Ні, повернутися");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Esc on an untouched form closes at once", async () => {
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("typed and erased is not a change", async () => {
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    await userEvent.type(screen.getByLabelText("Вх. №"), "1246");
    await userEvent.clear(screen.getByLabelText("Вх. №"));
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("a change asks; «Ні» keeps the dialog and the text", async () => {
    const onClose = vi.fn();
    const { container } = render(<Form onClose={onClose} />);
    await userEvent.type(screen.getByLabelText("Вх. №"), "1246");
    fireEvent.click(container.querySelector(".overlay-bg")!);
    expect(screen.getByRole("alertdialog", { name: "Закрити без збереження?" })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText("Ні, повернутися"));
    expect(screen.queryByText("Закрити без збереження?")).toBeNull();
    expect((screen.getByLabelText("Вх. №") as HTMLInputElement).value).toBe("1246");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(screen.getByRole("alertdialog")).getAllByRole("button", { name: "Закрити" }).pop()!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closing the tab is held back while there are changes", async () => {
    render(<Form onClose={() => undefined} />);
    const before = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(false);
    await userEvent.type(screen.getByLabelText("Вх. №"), "1");
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(true);
  });
});

describe("rule 9: a busy action is not sent twice", () => {
  it("two quick clicks make one request", async () => {
    let calls = 0;
    let finish = () => undefined as void;
    function Save() {
      const { busy, run } = useAction();
      return (
        <button
          disabled={busy}
          onClick={() =>
            run(() => {
              calls += 1;
              return new Promise<void>((r) => (finish = r));
            })
          }
        >
          Зберегти
        </button>
      );
    }
    render(<Save />);
    const button = screen.getByText("Зберегти");
    // both clicks land before React re-renders the button as disabled
    act(() => {
      button.click();
      button.click();
    });
    expect(calls).toBe(1);
    await act(async () => finish());
  });

  it("the error stays by the action", async () => {
    function Fail() {
      const { error, run } = useAction();
      return (
        <>
          <button onClick={() => run(() => Promise.reject(new Error("Такий номер уже є")))}>Зберегти</button>
          <p>{error}</p>
        </>
      );
    }
    render(<Fail />);
    await userEvent.click(screen.getByText("Зберегти"));
    expect(screen.getByText("Такий номер уже є")).toBeTruthy();
  });
});

describe("rule 11: a number box takes digits only", () => {
  it("typed and pasted letters are dropped", async () => {
    function Box() {
      const [v, setV] = useState("");
      return <NumberField aria-label="Аркушів" value={v} onChange={setV} />;
    }
    render(<Box />);
    const box = screen.getByLabelText("Аркушів") as HTMLInputElement;
    await userEvent.type(box, "1a2");
    expect(box.value).toBe("12");
    await userEvent.clear(box);
    box.focus();
    await userEvent.paste("12а");
    expect(box.value).toBe("12");
  });
});

describe("rule 12: dates as дд.мм.рррр", () => {
  it("the dots are put in, a day that does not exist is told", () => {
    expect(maskDmy("31022027")).toBe("31.02.2027");
    expect(maskDmy("3112")).toBe("31.12");
    expect(parseDmy("31.02.2027")).toBe("bad");
    expect(parseDmy("29.02.2028")).toBe("2028-02-29");
    expect(parseDmy("31.12")).toBeNull();
  });

  function Box({ onChange, min }: { onChange: (v: string) => void; min?: string }) {
    const [v, setV] = useState("");
    return (
      <DateField
        label="Строк"
        value={v}
        min={min}
        onChange={(x) => {
          setV(x);
          onChange(x);
        }}
      />
    );
  }

  it("31.02 gives nothing and says so when the box is left", async () => {
    const onChange = vi.fn();
    render(<Box onChange={onChange} />);
    await userEvent.type(screen.getByLabelText("Строк"), "31022027");
    expect(onChange).not.toHaveBeenCalledWith(expect.stringMatching(/\d{4}-/));
    await userEvent.tab();
    expect(screen.getByRole("alert").textContent).toBe("Такої дати немає");
  });

  it("a real day becomes ISO as soon as it is typed", async () => {
    const onChange = vi.fn();
    render(<Box onChange={onChange} />);
    await userEvent.type(screen.getByLabelText("Строк"), "15012027");
    expect(onChange).toHaveBeenLastCalledWith("2027-01-15");
  });

  it("before min is refused with the reason", async () => {
    const onChange = vi.fn();
    render(<Box onChange={onChange} min="2027-01-10" />);
    await userEvent.type(screen.getByLabelText("Строк"), "05012027");
    await userEvent.tab();
    expect(onChange).not.toHaveBeenCalledWith("2027-01-05");
    expect(screen.getByRole("alert").textContent).toBe("Не раніше 10.01.2027");
  });

  it("the calendar closes on Esc without closing the dialog", async () => {
    const onClose = vi.fn();
    render(
      <Modal title="Документ" onClose={onClose}>
        <Box onChange={() => undefined} />
      </Modal>,
    );
    await userEvent.click(screen.getByLabelText("Календар: Строк"));
    expect(screen.getByRole("dialog", { name: "Строк" })).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Строк" })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("rule 13: every table searches, sorts and says what is next when empty", () => {
  const rows = [
    { id: 1, no: "1246", who: "Коваль" },
    { id: 2, no: "1300", who: "Мельник" },
    { id: 3, no: "1250", who: "Бондар" },
  ];
  const table = (list = rows) => (
    <DataTable
      title="Документи"
      rows={list}
      rowKey={(r) => r.id}
      match={(r) => `${r.no} ${r.who}`}
      initialSort={{ key: "no", dir: 1 }}
      empty="Документів поки немає."
      columns={[
        { key: "no", label: "№", render: (r) => r.no, sort: (r) => r.no },
        { key: "who", label: "Хто", render: (r) => r.who, sort: (r) => r.who },
      ]}
    />
  );
  const firstCells = () => screen.getAllByRole("row").slice(1).map((r) => r.querySelector("td")!.textContent);

  it("sorts by a header, again — the other way", async () => {
    render(table());
    expect(firstCells()).toEqual(["1246", "1250", "1300"]);
    await userEvent.click(screen.getByRole("button", { name: "№" }));
    expect(firstCells()).toEqual(["1300", "1250", "1246"]);
  });

  it("searches, ✕ clears", async () => {
    render(table());
    await userEvent.type(screen.getByLabelText("Пошук"), "мельн");
    expect(firstCells()).toEqual(["1300"]);
    await userEvent.click(screen.getByLabelText("Очистити пошук"));
    expect(firstCells()).toHaveLength(3);
  });

  it("nothing found and nothing at all are said differently", async () => {
    const { unmount } = render(table());
    await userEvent.type(screen.getByLabelText("Пошук"), "xyz");
    expect(screen.getByText(/Нічого не знайдено за «xyz»/)).toBeTruthy();
    unmount();
    render(table([]));
    expect(screen.getByText("Документів поки немає.")).toBeTruthy();
  });
});

describe("rule 15: Ctrl+Enter saves the form, Esc closes", () => {
  it("Ctrl+Enter calls onSave", async () => {
    const onSave = vi.fn();
    render(
      <Modal title="Документ" onClose={() => undefined} onSave={onSave}>
        <input aria-label="Стислий зміст" />
      </Modal>,
    );
    await userEvent.type(screen.getByLabelText("Стислий зміст"), "{Control>}{Enter}{/Control}");
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("only the top dialog hears Esc", async () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(
      <Modal title="Документ" onClose={outer}>
        <Modal title="Підтвердити" onClose={inner}>
          <p>…</p>
        </Modal>
      </Modal>,
    );
    await userEvent.keyboard("{Escape}");
    expect(inner).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();
  });
});

describe("stage 2, rules 6–7: a field is saved when one leaves it", () => {
  it("leaving an untouched field sends nothing; two quick leaves send both, in order", async () => {
    const sent: string[] = [];
    let release = () => undefined as void;
    const save = vi.fn((v: { a: string; b: string }) => {
      sent.push(`${v.a}|${v.b}`);
      return sent.length === 1 ? new Promise<void>((r) => (release = r)) : Promise.resolve();
    });
    function Card() {
      const form = useForm({ a: "", b: "" });
      const auto = useAutosave(form.values, save);
      return (
        <>
          <input aria-label="A" value={form.values.a} onChange={(e) => form.set("a", e.target.value)} onBlur={() => auto.commit()} />
          <input aria-label="B" value={form.values.b} onChange={(e) => form.set("b", e.target.value)} onBlur={() => auto.commit()} />
          <button>out</button>
        </>
      );
    }
    render(<Card />);
    await userEvent.click(screen.getByLabelText("A"));
    await userEvent.click(screen.getByText("out"));
    expect(save).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText("A"), "1");
    await userEvent.type(screen.getByLabelText("B"), "2"); // leaving A while nothing is in flight yet
    await userEvent.click(screen.getByText("out")); // leaving B while A's save is still in flight
    await act(async () => release());
    expect(sent).toEqual(["1|", "1|2"]);
  });
});

describe("pages: at most seven buttons, the current always among them", () => {
  it("windows", () => {
    expect(pageWindow(0, 5)).toEqual([0, 1, 2, 3, 4]);
    expect(pageWindow(0, 25)).toEqual([0, 1, 2, 3, "…", 24]);
    expect(pageWindow(12, 25)).toEqual([0, "…", 11, 12, 13, "…", 24]);
    expect(pageWindow(24, 25)).toEqual([0, "…", 21, 22, 23, 24]);
    for (let p = 8; p < 40; p++) for (let c = 0; c < p; c++) {
      const w = pageWindow(c, p);
      expect(w.length).toBeLessThanOrEqual(7);
      expect(w).toContain(c);
      expect(w[0]).toBe(0);
      expect(w[w.length - 1]).toBe(p - 1);
    }
  });

  it("20 · 50 · 100 switches and is remembered", async () => {
    localStorage.clear();
    const rows = Array.from({ length: 134 }, (_, i) => ({ id: i, no: String(1000 + i), who: "Коваль" }));
    const table = () => (
      <DataTable title="Документи" rows={rows} rowKey={(r) => r.id} match={(r) => r.no} initialSort={{ key: "no", dir: 1 }} empty="—" columns={[{ key: "no", label: "№", render: (r) => r.no, sort: (r) => r.no }]} />
    );
    const { unmount } = render(table());
    expect(screen.getByText("1–20 з 134")).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("На сторінці"), "50");
    expect(screen.getByText("1–50 з 134")).toBeTruthy();
    await userEvent.click(screen.getByLabelText("Наступна сторінка"));
    expect(screen.getByText("51–100 з 134")).toBeTruthy();
    unmount();
    render(table());
    expect(screen.getByText("1–50 з 134")).toBeTruthy();
  });
});

it("login: a password filled by the browser does not hurry the cover, a key does (0.9.1)", async () => {
  render(<LoginPage onLogin={() => undefined} />);
  const rates: number[] = [];
  const book = document.querySelector(".book") as HTMLElement;
  book.getAnimations = () => [{ updatePlaybackRate: (r: number) => rates.push(r) }] as unknown as Animation[];
  fireEvent.keyDown(screen.getByLabelText("Логін"), { key: "Unidentified" });
  fireEvent.keyDown(screen.getByLabelText("Логін"), {});
  expect(rates).toEqual([]);
  fireEvent.keyDown(screen.getByLabelText("Логін"), { key: "a" });
  expect(rates).toEqual([5]);
});
