/**
 * Command palette (Ctrl/⌘ K, or the search button in the header). A native
 * <dialog> opened with showModal(): the rest of the page is inert, Esc
 * closes it, focus goes back to the opener. Keyboard: ↑/↓ (and Home/End)
 * move the active option, Enter opens it, Tab stays inside (focus trap on
 * top of the modal dialog). Results come from /search-index.json (same
 * origin, fetched on first use) and are rendered with textContent only.
 */
import { toggleTheme } from "./theme";

interface Doc {
  u: string;
  k: string;
  t: string;
  d: string;
  x: string;
}

const dialog = document.querySelector<HTMLDialogElement>("[data-palette]");
const openers = document.querySelectorAll<HTMLButtonElement>("[data-palette-open]");

if (dialog && typeof dialog.showModal === "function") {
  const input = dialog.querySelector<HTMLInputElement>("[data-palette-input]") as HTMLInputElement;
  const list = dialog.querySelector<HTMLUListElement>("[data-palette-list]") as HTMLUListElement;
  const status = dialog.querySelector<HTMLElement>("[data-palette-status]") as HTMLElement;
  const close = dialog.querySelector<HTMLButtonElement>("[data-palette-close]");
  const commands = [...list.querySelectorAll<HTMLLIElement>("[data-kind='command']")];
  const msg = (key: string) => dialog.dataset[key] ?? "";
  let docs: Doc[] | null = null;
  let loading: Promise<void> | null = null;
  let active = -1;
  let opener: HTMLElement | null = null;

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  for (const b of openers) {
    b.hidden = false;
    const kbd = b.querySelector<HTMLElement>("[data-kbd]");
    if (kbd && isMac) kbd.textContent = "⌘ K";
    b.addEventListener("click", () => open(b));
  }

  const options = () => [...list.querySelectorAll<HTMLLIElement>("[role='option']:not([hidden])")];

  function setActive(i: number): void {
    // Every option, hidden ones included: a filtered-out option must not
    // stay selected from an earlier query.
    for (const o of list.querySelectorAll("[role='option']")) o.setAttribute("aria-selected", "false");
    const opts = options();
    if (!opts.length) {
      active = -1;
      input.removeAttribute("aria-activedescendant");
      return;
    }
    active = (i + opts.length) % opts.length;
    opts.forEach((o, n) => {
      o.setAttribute("aria-selected", String(n === active));
    });
    const current = opts[active] as HTMLLIElement;
    input.setAttribute("aria-activedescendant", current.id);
    current.scrollIntoView({ block: "nearest" });
  }

  function load(): Promise<void> {
    loading ??= fetch("/search-index.json", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((value: unknown) => {
        docs = Array.isArray(value)
          ? (value as Doc[]).filter(
              (d) =>
                typeof d?.u === "string" &&
                d.u.startsWith("/") &&
                !d.u.startsWith("//") &&
                typeof d.t === "string",
            )
          : [];
      })
      .catch(() => {
        docs = [];
        status.textContent = msg("msgError");
      });
    return loading;
  }

  const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

  function render(): void {
    for (const old of list.querySelectorAll("[data-kind='result']")) old.remove();
    const q = norm(input.value.trim());
    const terms = q.split(/\s+/).filter(Boolean);
    for (const c of commands)
      c.hidden = terms.length > 0 && !terms.every((w) => norm(c.textContent ?? "").includes(w));
    if (!terms.length) {
      status.textContent = "";
      setActive(0);
      return;
    }
    if (!docs) {
      status.textContent = msg("msgLoading");
      void load().then(render);
      return;
    }
    const scored = docs
      .map((d) => {
        const title = norm(d.t);
        const all = `${title} ${norm(d.d)} ${norm(d.x)}`;
        if (!terms.every((w) => all.includes(w))) return null;
        const score = terms.reduce(
          (s, w) => s + (title.includes(w) ? 3 : 0) + (norm(d.d).includes(w) ? 1 : 0),
          0,
        );
        return { d, score };
      })
      .filter((x): x is { d: Doc; score: number } => x !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
    scored.forEach(({ d }, i) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");
      li.id = `palette-result-${i}`;
      li.dataset.kind = "result";
      li.dataset.href = d.u;
      const kind = document.createElement("span");
      kind.className = "palette__kind";
      kind.textContent = d.k === "post" ? "article" : d.k;
      const label = document.createElement("span");
      label.className = "palette__label";
      label.textContent = d.t;
      li.append(kind, label);
      list.append(li);
    });
    const visible = options().length;
    status.textContent = visible ? msg("msgCount").replace("{n}", String(visible)) : msg("msgNone");
    setActive(0);
  }

  function choose(li: HTMLLIElement | undefined): void {
    if (!li) return;
    if (li.dataset.action === "theme") {
      toggleTheme();
      dialog?.close();
      return;
    }
    const href = li.dataset.href;
    if (href?.startsWith("/") && !href.startsWith("//")) {
      dialog?.close();
      window.location.assign(href);
    }
  }

  function open(from: HTMLElement | null): void {
    if (dialog?.open) return;
    opener = from ?? (document.activeElement as HTMLElement | null);
    input.value = "";
    render();
    dialog?.showModal();
    input.focus();
    void load();
  }

  dialog.addEventListener("close", () => {
    opener?.focus();
  });
  close?.addEventListener("click", () => dialog.close());
  // A click on the backdrop (the dialog element itself, outside its box) closes it.
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  list.addEventListener("click", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLLIElement>("[role='option']");
    if (li) choose(li);
  });
  input.addEventListener("input", render);
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") setActive(active + 1);
    else if (e.key === "ArrowUp") setActive(active - 1);
    else if (e.key === "Home" && e.ctrlKey) setActive(0);
    else if (e.key === "End" && e.ctrlKey) setActive(options().length - 1);
    else if (e.key === "Enter") choose(options()[active]);
    else if (e.key === "Tab") {
      // Focus trap: the input and the close button are the only stops.
      const stops = [input, close].filter((x): x is HTMLInputElement | HTMLButtonElement => Boolean(x));
      const i = stops.indexOf(document.activeElement as HTMLInputElement);
      const next = stops[(i + (e.shiftKey ? -1 : 1) + stops.length) % stops.length];
      next?.focus();
    } else return;
    e.preventDefault();
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (dialog.open) dialog.close();
      else open(null);
    }
  });
}
