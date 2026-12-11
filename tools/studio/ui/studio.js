// Gold-Bug Studio client. Talks only to its own server (same origin); every
// request carries the per-session CSRF token from the page. Text from files
// and the server is only ever inserted with textContent / value.
const meta = (name) => document.querySelector(`meta[name="${name}"]`)?.getAttribute("content") ?? "";
const TOKEN = meta("studio-token");
const $ = (id) => document.getElementById(id);

async function api(method, path, body, type = "application/json") {
  const init = { method, headers: { "X-Studio-Token": TOKEN }, credentials: "same-origin" };
  if (body !== undefined) {
    init.headers["Content-Type"] = type;
    init.body = type === "application/json" ? JSON.stringify(body) : body;
  }
  const res = await fetch(path, init);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

let current = null; // { collection, slug }

function item(entry) {
  const li = document.createElement("li");
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.collection = entry.collection;
  b.dataset.slug = entry.slug;
  b.textContent = entry.title;
  const small = document.createElement("small");
  small.textContent = [
    entry.date,
    entry.draft ? "draft" : "",
    entry.status === "draft-review" ? "to review" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  b.append(small);
  b.addEventListener("click", () => open(entry.collection, entry.slug));
  li.append(b);
  return li;
}

async function refresh() {
  const { ok, data } = await api("GET", "/api/list");
  if (!ok) return;
  for (const key of ["posts", "projects", "pages"]) $(`list-${key}`).replaceChildren(...data[key].map(item));
  const topic = $("topic");
  if (!topic.options.length)
    for (const t of data.topics) {
      const o = document.createElement("option");
      o.value = t;
      o.textContent = t;
      topic.append(o);
    }
  for (const b of document.querySelectorAll(".list button"))
    b.setAttribute(
      "aria-current",
      String(current && b.dataset.slug === current.slug && b.dataset.collection === current.collection),
    );
}

async function open(collection, slug) {
  const q = new URLSearchParams({ collection, slug });
  const { ok, data } = await api("GET", `/api/file?${q}`);
  if (!ok) return;
  current = { collection, slug };
  $("empty").hidden = true;
  $("editor").hidden = false;
  $("images").hidden = collection !== "blog";
  $("editor-title").textContent = slug;
  $("editor-path").textContent = `src/content/${collection}/${slug}.md`;
  $("text").value = data.text;
  $("problems").replaceChildren();
  $("save-state").textContent = "";
  const preview = meta("studio-preview");
  const path =
    collection === "blog"
      ? `/writing/${slug}/`
      : collection === "projects"
        ? `/work/${slug}/`
        : "/about/#now";
  const link = $("preview");
  if (preview) {
    link.href = new URL(path, preview).href;
    link.hidden = false;
  }
  refresh();
}

$("editor").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!current) return;
  const { status, data } = await api("PUT", "/api/file", { ...current, text: $("text").value });
  const state = $("save-state");
  const problems = $("problems");
  problems.replaceChildren();
  if (status === 200) {
    $("text").value = data.text;
    state.textContent = "Saved.";
    state.className = "ok";
    refresh();
  } else {
    state.textContent =
      status === 422
        ? "Not saved: the file would not pass the schema."
        : `Not saved: ${data.error ?? status}`;
    state.className = "bad";
    for (const p of data.problems ?? []) {
      const li = document.createElement("li");
      li.textContent = p;
      problems.append(li);
    }
  }
});

const newForm = $("new-form");
newForm.type.addEventListener("change", () => {
  for (const el of newForm.querySelectorAll("[data-for]")) el.hidden = el.dataset.for !== newForm.type.value;
});
newForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(newForm);
  const { ok, data } = await api("POST", "/api/new", Object.fromEntries(f));
  if (!ok) return alert(data.error ?? "could not create the file");
  newForm.reset();
  await refresh();
  open(data.collection, data.slug);
});

$("image-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!current) return;
  const form = e.currentTarget;
  const file = form.file.files[0];
  if (!file) return;
  const q = new URLSearchParams({
    slug: current.slug,
    alt: form.alt.value,
    name: form.name.value || file.name.replace(/\.[^.]*$/, ""),
  });
  const state = $("image-state");
  const { ok, data } = await api("POST", `/api/image?${q}`, file, "application/octet-stream");
  if (!ok) {
    state.textContent = data.error ?? "upload failed";
    state.className = "bad";
    return;
  }
  const text = $("text");
  const at = text.selectionStart ?? text.value.length;
  text.value = `${text.value.slice(0, at)}\n${data.markdown}\n${text.value.slice(at)}`;
  state.textContent = `Saved as ${data.file}; inserted. Save the text to keep the reference.`;
  state.className = "ok";
  form.reset();
});

let polling = null;
async function poll() {
  const { data } = await api("GET", "/api/job");
  $("log").textContent = data.log ?? "";
  $("log").scrollTop = $("log").scrollHeight;
  const busy = Boolean(data.running);
  for (const id of ["dry-run", "publish"]) $(id).disabled = busy || !meta("studio-target");
  if (!busy && polling) {
    clearInterval(polling);
    polling = null;
    refresh();
  }
}
async function start(path, body) {
  const { ok, data } = await api("POST", path, body);
  if (!ok) {
    $("log").textContent = data.error ?? "failed";
    return;
  }
  polling ??= setInterval(poll, 700);
  poll();
}
$("commit-form").addEventListener("submit", (e) => {
  e.preventDefault();
  start("/api/commit", { message: e.currentTarget.message.value });
});
$("dry-run").addEventListener("click", () => start("/api/publish", { mode: "dry-run" }));
$("publish").addEventListener("click", () => {
  if (confirm(`Publish the committed state to ${meta("studio-target")}? Run a dry run first.`))
    start("/api/publish", { mode: "publish" });
});

$("target-note").textContent = meta("studio-target")
  ? `publishes to ${meta("studio-target")}`
  : "no PUBLISH_SSH_TARGET in private/studio.env: publishing is off";
if (!meta("studio-target")) for (const id of ["dry-run", "publish"]) $(id).disabled = true;
refresh();
poll();
