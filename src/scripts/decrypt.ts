/**
 * Decrypt animation of the home headline (R7 §3): once per session, under
 * 1.4 s, never under reduced motion. The real text is in the HTML (readable
 * without JS and by screen readers throughout: the animated copy is
 * aria-hidden, the original stays in a visually hidden span). Each letter
 * keeps its own width while a cipher glyph is drawn over it (CSS ::after
 * from a data attribute), so nothing moves: no layout shift. At the end the
 * original nodes are put back exactly as they were.
 */
const KEY = "decrypted";
const GLYPHS = "‡†¶‖§*;:()0123456789ⁿ³−";
const DURATION = 1300;
const h1 = document.querySelector<HTMLElement>("[data-decrypt]");

function seen(): boolean {
  try {
    if (sessionStorage.getItem(KEY)) return true;
    sessionStorage.setItem(KEY, "1");
  } catch {
    return true; // no storage: do not animate on every page view
  }
  return false;
}

if (h1 && !matchMedia("(prefers-reduced-motion: reduce)").matches && !seen()) {
  const original = [...h1.childNodes];
  const text = h1.textContent ?? "";
  const sr = document.createElement("span");
  sr.className = "visually-hidden";
  sr.textContent = text;
  const shown = document.createElement("span");
  shown.setAttribute("aria-hidden", "true");
  shown.className = "decrypt";
  const letters: HTMLSpanElement[] = [];
  // Rebuild the same structure (text and the gradient span), letter by letter.
  for (const node of original) {
    const target =
      node.nodeType === Node.ELEMENT_NODE
        ? Object.assign(document.createElement("span"), { className: (node as HTMLElement).className })
        : shown;
    if (target !== shown) shown.append(target);
    for (const ch of node.textContent ?? "") {
      if (/\s/.test(ch)) {
        target.append(document.createTextNode(ch));
        continue;
      }
      const s = document.createElement("span");
      s.className = "decrypt__l";
      s.textContent = ch;
      target.append(s);
      letters.push(s);
    }
  }
  h1.replaceChildren(sr, shown);
  const start = performance.now();
  const step = (now: number) => {
    const p = Math.min((now - start) / DURATION, 1);
    const solved = Math.floor(p * p * (letters.length + 1));
    letters.forEach((l, i) => {
      if (i < solved) {
        l.removeAttribute("data-g");
      } else if (Math.random() < 0.35 || !l.dataset.g) {
        l.dataset.g = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
      }
    });
    if (p < 1) requestAnimationFrame(step);
    else h1.replaceChildren(...original);
  };
  requestAnimationFrame(step);
}
