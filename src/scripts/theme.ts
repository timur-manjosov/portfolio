/**
 * Theme switch (vault = dark, paper = light). Progressive enhancement: the
 * button is `hidden` in the HTML and only revealed here; without JS the
 * site simply follows the OS setting. /theme-init.js applies a saved choice
 * before first paint. The choice is stored in localStorage ("theme"), the
 * only thing this site ever stores (privacy policy).
 */
const STORAGE_KEY = "theme";
const root = document.documentElement;
const media = window.matchMedia("(prefers-color-scheme: dark)");

export function effectiveTheme(): "light" | "dark" {
  const explicit = root.getAttribute("data-theme");
  if (explicit === "light" || explicit === "dark") return explicit;
  return media.matches ? "dark" : "light";
}

const buttons = () => document.querySelectorAll<HTMLButtonElement>("[data-theme-toggle]");

function sync(): void {
  for (const b of buttons()) b.setAttribute("aria-pressed", String(effectiveTheme() === "dark"));
}

export function toggleTheme(): void {
  const next = effectiveTheme() === "dark" ? "light" : "dark";
  root.setAttribute("data-theme", next);
  sync();
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Storage blocked: the choice simply lasts for this page view.
  }
}

for (const b of buttons()) {
  b.hidden = false;
  b.addEventListener("click", toggleTheme);
}
sync();
media.addEventListener("change", sync);
