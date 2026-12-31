/* docs/contracts/first-trial.md, rule 20: the colours live in theme.css only, and text on them stays readable. */
import { expect, it } from "vitest";
import css from "./index.css?raw";
import theme from "./theme.css?raw";

const colour = (name: string) => theme.match(new RegExp(`--${name}: (#[0-9A-Fa-f]{6})`))![1];
const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [light(colour(a)), light(colour(b))].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

it.each([
  ["on-primary", "primary"],
  ["on-secondary", "secondary"],
  ["muted-on-secondary", "secondary"],
  ["late-on-secondary", "secondary"],
  ["on-late", "late"],
  ["wait-ink", "wait-bg"],
  ["ink", "ground"],
  ["ink-2", "hover"],
  ["ink-3", "panel"],
  ["late", "panel"],
])("%s on %s is readable (4.5:1)", (text, fill) => expect(contrast(text, fill)).toBeGreaterThanOrEqual(4.5));

it("index.css has no colour of its own", () => {
  expect(css.length).toBeGreaterThan(1000);
  expect(css.replace(/url\([^)]*\)/g, "").match(/#[0-9a-fA-F]{3,8}\b(?=[;, )])|rgba?\(|hsla?\(/g)).toBeNull();
});
