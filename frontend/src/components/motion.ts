/* Motion that CSS alone cannot do: from where a thing was to where it is (live.md). Only transform
   and opacity; nothing under «less motion» (and in the tests, where there is no layout). */
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

export function animate(el: Element, frames: Keyframe[], duration: number): Animation | null {
  if (!("animate" in el) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  return el.animate(frames, { duration, easing: EASE, fill: "backwards" });
}

/** «No»: a wrong password, a form with something missing. */
export const shake = (el: Element) => animate(el, [0, -9, 8, -6, 4, -2, 0].map((x) => ({ transform: `translateX(${x}px)` })), 420);

/** The row, tile or button pressed last: a window grows out of it. */
let pressed: { el: Element; rect: DOMRect; at: number } | null = null;
const press = (target: EventTarget | null) => {
  const el = target instanceof Element ? target.closest("li, tr, button") : null;
  pressed = el && { el, rect: el.getBoundingClientRect(), at: performance.now() };
};
document.addEventListener("pointerdown", (e) => press(e.target), true);
document.addEventListener("keydown", (e) => e.key === "Enter" && press(e.target), true);
export const lastPressed = () => (pressed && performance.now() - pressed.at < 1500 ? pressed : null);

const over = (from: DOMRect, to: DOMRect) => `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
export function grow(el: Element, from: DOMRect | undefined) {
  animate(el, from ? [{ transform: over(from, el.getBoundingClientRect()), opacity: 0.3 }, {}] : [{ transform: "scale(0.97)", opacity: 0 }, {}], 480);
}
/** The window is gone at once; a copy of it goes back into the row. */
export function shrink(el: Element, to: DOMRect | undefined) {
  const at = el.getBoundingClientRect();
  const copy = el.cloneNode(true) as HTMLElement;
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  const layer = document.createElement("div");
  layer.className = "over leaving";
  layer.append(copy);
  document.body.append(layer);
  const run = animate(copy, [{ opacity: 1 }, to ? { transform: over(to, at), opacity: 0 } : { transform: "scale(0.97)", opacity: 0 }], 280);
  if (run) run.onfinish = run.oncancel = () => layer.remove();
  else layer.remove();
}

type Places = Map<string, { rect: DOMRect; column: string }>;
/** Where every ``data-id`` tile of the board stands now. */
export const placesOf = (board: Element): Places =>
  new Map([...board.querySelectorAll<HTMLElement>("[data-id]")].map((el) => [el.dataset.id!, { rect: el.getBoundingClientRect(), column: el.dataset.column! }]));
/** After the board was drawn anew: a tile that changed its column flies there, the rest make room. */
export function flyFrom(board: Element, was: Places) {
  for (const el of board.querySelectorAll<HTMLElement>("[data-id]")) {
    const before = was.get(el.dataset.id!);
    const now = el.getBoundingClientRect();
    if (!before) {
      animate(el, [{ transform: "translateY(-16px)", opacity: 0 }, {}], 460);
      continue;
    }
    const x = before.rect.left - now.left;
    const y = before.rect.top - now.top;
    if (!x && !y) continue;
    if (before.column === el.dataset.column) {
      animate(el, [{ transform: `translate(${x}px, ${y}px)` }, {}], 360);
      continue;
    }
    // the columns scroll and would cut it on the way: a copy over them flies instead
    const copy = el.cloneNode(true) as HTMLElement;
    copy.removeAttribute("data-id");
    copy.setAttribute("aria-hidden", "true");
    copy.className = "flying";
    copy.style.cssText = `left:${now.left}px;top:${now.top}px;width:${now.width}px`;
    board.append(copy);
    const run = animate(
      copy,
      [{ transform: `translate(${x}px, ${y}px)` }, { transform: `translate(${x * 0.45}px, ${y * 0.45 - 16}px) rotate(1.2deg) scale(1.03)`, offset: 0.45 }, { transform: "none" }],
      640,
    );
    if (!run) copy.remove();
    else {
      el.style.visibility = "hidden";
      run.onfinish = run.oncancel = () => {
        copy.remove();
        el.style.visibility = "";
      };
    }
  }
}
