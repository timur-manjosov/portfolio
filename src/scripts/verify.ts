/**
 * "Verify in your browser" (R7 §7): fetch the article's Markdown twin from
 * this origin, hash the exact bytes with crypto.subtle (SHA-256), and check
 * d and h = SHA-256(h_prev ‖ d) against the values printed on the page.
 * The button is hidden without JS or without crypto.subtle (insecure
 * contexts); the result is announced in a status line (textContent only).
 */
const box = document.querySelector<HTMLElement>("[data-proof]");
const button = box?.querySelector<HTMLButtonElement>("[data-proof-verify]");
const out = box?.querySelector<HTMLElement>("[data-proof-result]");

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const bytes = (h: string) => new Uint8Array((h.match(/../g) ?? []).map((x) => Number.parseInt(x, 16)));

if (box && button && out && globalThis.crypto?.subtle) {
  const { twin = "", digest = "", prev = "", hash = "" } = box.dataset;
  button.hidden = false;
  button.addEventListener("click", async () => {
    button.disabled = true;
    out.dataset.state = "busy";
    out.textContent = box.dataset.msgBusy ?? "";
    try {
      if (!twin.startsWith("/") || twin.startsWith("//")) throw new Error("bad twin path");
      const res = await fetch(twin, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const d = hex(await crypto.subtle.digest("SHA-256", await res.arrayBuffer()));
      const joined = new Uint8Array(64);
      joined.set(bytes(prev), 0);
      joined.set(bytes(d), 32);
      const h = hex(await crypto.subtle.digest("SHA-256", joined));
      const ok = d === digest && h === hash;
      out.dataset.state = ok ? "ok" : "fail";
      out.textContent = `${ok ? box.dataset.msgOk : box.dataset.msgFail} d = ${d.slice(0, 16)}…, h = ${h.slice(0, 16)}…`;
    } catch {
      out.dataset.state = "fail";
      out.textContent = box.dataset.msgError ?? "";
    } finally {
      button.disabled = false;
    }
  });
}
