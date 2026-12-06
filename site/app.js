{
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = (v, d = 2) => v == null || isNaN(v) ? "–" : Number(v).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
const sign = (v, d = 2) => v == null ? "" : (v > 0 ? "+" : v < 0 ? "−" : "") + nf(Math.abs(v), d);
const dir = (v) => v > 0 ? "up" : v < 0 ? "down" : "muted";
const IST = { timeZone: "Asia/Kolkata" };
const istDate = (iso, o) => new Date(iso).toLocaleString("en-IN", { ...IST, ...o });
const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 60) return `${Math.max(m, 1)} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} hr ago` : istDate(iso, { weekday: "short", day: "numeric", month: "short" });
};
const MODEL_NAMES = { "gemini-4-hydrogen": "Gemini 4 Hydrogen", "gemini-3.8-flash": "Gemini 3.8 Flash", "gemini-flash-latest": "Gemini Flash", "gemini-3.5-flash-lite": "Gemini 3.5 Flash Lite", "gemini-4-carbon": "Gemini 4 Carbon" };

let D = null;          // latest.json
let B = null;          // current briefing
const lookup = {};     // story id -> story
const state = { sec: "markets", q: "", sort: "top", country: "" };

/* ---------------- market board ---------------- */
function quoteCell(q, big) {
  if (!q) return "";
  const unit = q.unit === "₹" ? "₹" : q.unit === "$" ? "$" : "";
  const d = q.price > 1000 ? 2 : q.price < 10 ? 3 : 2;
  if (big) {
    return `<div><div class="n">${esc(q.name)}</div><div class="p num">${unit}${nf(q.price, d)}</div>
      <div class="c num ${dir(q.change ?? q.pct)}">${sign(q.change, d)} <span>(${sign(q.pct)}%)</span></div>
      ${q.week_pct != null ? `<div class="w num">1 week ${sign(q.week_pct)}%</div>` : ""}</div>`;
  }
  return `<div title="${esc(q.name)}"><b>${esc(q.name)}</b><span class="num">${unit}${nf(q.price, d)} <span class="${dir(q.pct)}">${sign(q.pct)}%</span></span></div>`;
}

function renderBoard(m) {
  const I = m.indices || {};
  const g = (n) => (m.global || []).find((x) => x.name === n);
  const c = (n) => (m.commodities || []).find((x) => x.name === n);
  $("big").innerHTML = [I["NIFTY 50"], I["SENSEX"], I["NIFTY BANK"], g("GIFT Nifty"), I["INDIA VIX"], c("USD/INR")].map((q) => quoteCell(q, true)).join("");
  const ticks = ["Gold", "Silver", "Brent crude", "WTI crude", "Natural gas", "Copper", "Bitcoin"].map(c)
    .concat([I["NIFTY MIDCAP 100"], I["NIFTY SMLCAP 100"], I["NIFTY FIN SERVICE"]])
    .concat((m.global || []).filter((x) => x.name !== "GIFT Nifty"));
  $("tick").innerHTML = ticks.map((q) => quoteCell(q, false)).join("");

  const st = m.status || {};
  const open = /open/i.test(st.state || "") && !/close/i.test(st.state || "");
  $("status").innerHTML = `<span class="pill ${open ? "open" : ""}"><i></i>${esc(st.message || "Market status unknown")}${st.trade_date ? ` · last data ${esc(st.trade_date)}` : ""}</span>`;
}

function figuresHTML(m) {
  const I = m.indices || {};
  const st = m.status || {};
  const secs = m.sectors || [];
  const mx = Math.max(0.5, ...secs.map((s) => Math.abs(s.pct || 0)));
  const sectors = secs.map((s) => {
    const w = (Math.abs(s.pct) / mx) * 50;
    const pos = s.pct >= 0 ? `left:50%;width:${w}%;background:var(--up)` : `right:50%;width:${w}%;background:var(--down)`;
    return `<span>${esc(s.name)}</span><div class="bar"><span style="${pos}"></span></div><span class="num ${dir(s.pct)}">${sign(s.pct)}%</span>`;
  }).join("") || `<span class="muted">No sector data right now.</span>`;

  const flows = m.flows || [];
  const fx = Math.max(1, ...flows.map((f) => Math.abs(f.net || 0)));
  let html = flows.map((f) => {
    const w = (Math.abs(f.net) / fx) * 50;
    const pos = f.net >= 0 ? `left:50%;width:${w}%;background:var(--up)` : `right:50%;width:${w}%;background:var(--down)`;
    const who = f.who === "DII" ? "Domestic institutions (DII)" : "Foreign investors (FII/FPI)";
    return `<div class="flow"><div class="top"><span>${esc(who)}</span><span class="num ${dir(f.net)}">${f.net >= 0 ? "bought" : "sold"} ₹${nf(Math.abs(f.net), 0)} cr</span></div>
      <div class="track"><span style="${pos}"></span></div><div class="note" style="margin:2px 0 0">${esc(f.date)} · bought ₹${nf(f.buy, 0)} cr, sold ₹${nf(f.sell, 0)} cr</div></div>`;
  }).join("");
  const n = I["NIFTY 50"];
  if (n && n.advances != null) {
    const t = n.advances + n.declines || 1;
    html += `<div class="flow"><div class="top"><span>Nifty 50 stocks</span><span class="num"><span class="up">${n.advances} up</span> · <span class="down">${n.declines} down</span></span></div>
      <div class="breadth"><span style="width:${(n.advances / t) * 100}%;background:var(--up)"></span><span style="width:${(n.declines / t) * 100}%;background:var(--down)"></span></div></div>`;
  }
  const day = st.trade_date ? `, session of ${esc(st.trade_date.split(" ")[0])}` : ", last session";
  return `<div class="board-lower"><div><h4>Sectors${day}</h4><div class="bars">${sectors}</div></div>
    <div><h4>Money flows and breadth</h4><div class="flows">${html || `<span class="muted">No flow data right now.</span>`}</div>
    <p class="note">Prices: NSE, Moneycontrol, Business Insider, CoinGecko. Gold and silver are international prices in US$ per ounce.</p></div></div>`;
}

/* ---------------- briefing ---------------- */
function chips(ids) {
  const list = (ids || []).map((id) => [id, lookup[id] || (B && B.stories[id])]).filter((x) => x[1]);
  const total = {}, seen = {};
  list.forEach(([, s]) => (total[s.source] = (total[s.source] || 0) + 1));
  return `<div class="src">${list.map(([id, s]) => {
    seen[s.source] = (seen[s.source] || 0) + 1;
    const label = total[s.source] > 1 ? `${s.source} ${seen[s.source]}` : s.source;
    return `<button class="chipb" data-id="${esc(id)}" title="${esc(s.title)}">${esc(label)}</button>`;
  }).join("")}</div>`;
}
const pointList = (pts) => pts && pts.length ? `<ul class="pts">${pts.map((p) => `<li>${esc(p.text)}${chips(p.ids)}</li>`).join("")}</ul>` : `<p class="muted">Nothing notable in today's sources.</p>`;
const ARROW = `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h14m-5-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function renderBrief(b) {
  B = b;
  if (!b) {
    $("brief").innerHTML = `<p class="kicker">No AI briefing yet</p><div class="empty">The briefing is written at about 7 AM and 4 PM India time. Until then, the headlines below are live.</div>${figuresHTML(D.markets || {})}`;
    return;
  }
  const x = b.brief;
  const when = istDate(b.generated_at, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const chain = (c) => `<div class="chain"><div class="step"><b>Cause</b>${esc(c.cause)}</div><div class="arr">${ARROW}</div>
    <div class="step"><b>Effect</b>${esc(c.effect)}</div><div class="arr">${ARROW}</div>
    <div class="step last"><b>What it means for India</b>${esc(c.india_impact)}</div>${chips(c.ids)}</div>`;
  $("brief").innerHTML = `
    <p class="kicker">${b.mode === "morning" ? "Morning briefing, before the market opens" : "Evening briefing, after the close"} · ${esc(when)} IST · written by ${esc(MODEL_NAMES[b.model] || b.model)} from linked stories</p>
    <h2 class="lead">${esc(x.headline)}</h2>
    <p class="dek">${esc(x.summary)}</p>
    <div class="cols">
      <div class="story-col">
        <h3>${esc(x.market.title || "The market")}</h3>
        ${x.market.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}
        ${figuresHTML(D.markets || {})}
        <h3>Cause and effect</h3>
        <div class="chains">${x.chains.length ? x.chains.map(chain).join("") : `<p class="muted">No clear chains today.</p>`}</div>
        <h3>What's driving markets</h3>${pointList(x.drivers)}
        ${x.followups.length ? `<h3>Following up from the last briefing</h3>${pointList(x.followups)}` : ""}
      </div>
      <aside class="rail">
        <h3>What to watch</h3>${pointList(x.watch)}
        <h3>Government and policy</h3>${pointList(x.policy)}
        <h3>Commodities and bullion</h3>${pointList(x.commodities)}
        <h3>Companies and founders</h3>${pointList(x.corporate)}
      </aside>
    </div>
    <h3 class="sec-h">Around the world</h3>
    <div class="world">${x.world.map((w) => `<div><h4>${esc(w.region)}</h4>${pointList(w.points)}</div>`).join("") || `<p class="muted">No world roundup.</p>`}</div>`;
}

/* ---------------- story details ---------------- */
function explainerHTML(s) {
  const e = s.explainer || (B && B.explainers && B.explainers[s.id]);
  let h = "";
  if (e) {
    h += e.what.map((p) => `<p>${esc(p)}</p>`).join("");
    if (e.why) h += `<h4>Why it matters</h4><p>${esc(e.why)}</p>`;
    if (e.impact) h += `<h4>Market impact</h4><p>${esc(e.impact)}</p>`;
    if (e.numbers && e.numbers.length) h += `<div class="nums">${e.numbers.map((n) => `<span>${esc(n)}</span>`).join("")}</div>`;
    h += `<p class="note">AI explainer from the ${esc(e.from)} (${esc(e.via)}).</p>`;
  } else {
    h += `<p>${esc(s.summary || "")}</p><p class="note">No AI explainer for this story. Explainers are written for the most important stories at each briefing.</p>`;
  }
  const others = (s.sources || []).filter((x) => x.link !== s.link);
  if (others.length) h += `<div class="alsos">Also covered by: ${others.map((o) => `<a href="${esc(o.link)}" target="_blank" rel="noopener">${esc(o.source)}</a>`).join(", ")}</div>`;
  h += `<a class="read" href="${esc(s.link)}" target="_blank" rel="noopener">Read the full article on ${esc(s.source)} ↗</a>`;
  return h;
}

function openSheet(id) {
  const s = lookup[id] || (B && B.stories[id] && { id, ...B.stories[id] });
  if (!s) return;
  $("sheet-body").innerHTML = `<button class="x" aria-label="Close">×</button><h3 class="serif">${esc(s.title)}</h3>
    <div class="note">${esc(s.source)} · ${esc(istDate(s.published, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))} IST</div>${explainerHTML(s)}`;
  const dlg = $("sheet");
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
}

/* ---------------- sections ---------------- */
function renderTabs() {
  $("tabs").innerHTML = D.sections.map((s) => `<button class="tab" role="tab" data-sec="${esc(s.id)}" aria-selected="${s.id === state.sec}">${esc(s.title)} <span class="muted">${s.stories.length}</span></button>`).join("");
}

function currentStories() {
  let list;
  if (state.q) {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    const seen = new Set();
    list = [];
    for (const sec of D.sections) for (const s of sec.stories) {
      const t = (s.title + " " + s.summary + " " + s.source).toLowerCase();
      if (!seen.has(s.id) && words.every((w) => t.includes(w))) { seen.add(s.id); list.push(s); }
    }
  } else {
    list = (D.sections.find((s) => s.id === state.sec) || { stories: [] }).stories.slice();
    if (state.country) list = list.filter((s) => (s.countries || []).includes(state.country));
  }
  if (state.sort === "new") list.sort((a, b) => new Date(b.published) - new Date(a.published));
  else list.sort((a, b) => b.score - a.score);
  return list;
}

function renderFilters() {
  const sec = D.sections.find((s) => s.id === state.sec);
  if (state.q || !sec || !sec.stories.some((s) => s.countries)) { $("filters").innerHTML = ""; return; }
  const count = {};
  sec.stories.forEach((s) => (s.countries || []).forEach((c) => (count[c] = (count[c] || 0) + 1)));
  const names = Object.keys(count).sort((a, b) => count[b] - count[a]);
  $("filters").innerHTML = [`<button class="f" data-c="" aria-pressed="${!state.country}">All</button>`]
    .concat(names.map((c) => `<button class="f" data-c="${esc(c)}" aria-pressed="${state.country === c}">${esc(c)} ${count[c]}</button>`)).join("");
}

function renderList() {
  const list = currentStories();
  $("list").innerHTML = list.length ? list.map((s) => `<li class="item" data-id="${esc(s.id)}">
    <h3 class="serif"><button aria-expanded="false">${esc(s.title)}</button></h3>
    <div class="m"><span>${esc(s.source)}</span><span>${esc(ago(s.published))}</span>
      ${s.sources.length > 1 ? `<span>+${s.sources.length - 1} more source${s.sources.length > 2 ? "s" : ""}</span>` : ""}
      ${s.explainer ? `<span class="tag">Explained</span>` : ""}${s.top ? `<span class="tag ghost">Top story</span>` : ""}</div>
    ${s.summary ? `<p class="s">${esc(s.summary)}</p>` : ""}</li>`).join("")
    : `<li class="empty">${state.q ? "No stories match that search." : "No stories in this section right now."}</li>`;
}

function renderSection() { renderTabs(); renderFilters(); renderList(); }

function setSection(id, push) {
  if (!D.sections.some((s) => s.id === id)) id = "markets";
  state.sec = id; state.country = "";
  if (push && location.hash !== "#" + id) history.replaceState(null, "", "#" + id);
  renderSection();
}

/* ---------------- private lock ---------------- */
const PW_KEY = "newsdesk-pw";
let PW = null;
try { PW = (localStorage.getItem(PW_KEY) || sessionStorage.getItem(PW_KEY) || "").trim() || null; } catch (e) { PW = null; }
const keyCache = {};
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function unseal(obj, pw) {
  if (!obj || obj.locked !== 1) return obj;
  if (!pw) throw new Error("locked");
  const ck = `${obj.salt}|${obj.iter}|${pw}`;
  if (!keyCache[ck]) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    keyCache[ck] = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64(obj.salt), iterations: obj.iter, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  }
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(obj.iv) }, keyCache[ck], b64(obj.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

async function fetchRaw(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
const getJSON = async (url) => unseal(await fetchRaw(url), PW);

function forgetPassword() {
  try { localStorage.removeItem(PW_KEY); sessionStorage.removeItem(PW_KEY); } catch (e) { /* storage blocked */ }
}

function showLock(raw) {
  $("lock").hidden = false;
  $("pw").focus();
  $("lockForm").onsubmit = async (e) => {
    e.preventDefault();
    $("unlock").disabled = true;
    $("lockErr").textContent = "";
    const pw = $("pw").value.trim();   // spaces before or after are ignored
    try {
      D = await unseal(raw, pw);
      PW = pw;
      try { ($("remember").checked ? localStorage : sessionStorage).setItem(PW_KEY, pw); } catch (err) { /* storage blocked */ }
      $("lock").hidden = true;
      $("pw").value = "";
      boot();
    } catch (err) {
      $("lockErr").textContent = "That password is not right. Try again.";
    }
    $("unlock").disabled = false;
  };
}

/* ---------------- hot news ticker ---------------- */
function renderHot() {
  const ids = (D.hot || []).filter((id) => lookup[id]);
  if (!ids.length) { $("hotbar").hidden = true; return; }
  const item = (id, copy) => {
    const s = lookup[id];
    const fresh = Date.now() - new Date(s.published) < 2 * 3600e3;
    return `<button class="hot-item" data-id="${esc(id)}"${copy ? ' tabindex="-1" aria-hidden="true"' : ""}>${fresh ? '<span class="new">New</span>' : ""}<b>${esc(s.source)}</b><span class="t">${esc(s.title)}</span></button>`;
  };
  $("hot").innerHTML = ids.map((id) => item(id, false)).join("") + ids.map((id) => item(id, true)).join("");
  $("hotbar").hidden = false;
  requestAnimationFrame(() => {
    const w = $("hot").scrollWidth / 2;
    $("hot").style.setProperty("--dur", `${Math.max(30, Math.round(w / 70))}s`);
  });
}

/* ---------------- loading ---------------- */
async function loadBrief(file) {
  if (!file) { renderBrief(null); return; }
  try {
    renderBrief(await getJSON(`data/briefings/${file}`));
  } catch (e) {
    $("brief").innerHTML = `<div class="empty">Could not load this briefing.</div>`;
  }
}

function indexStories() {
  for (const k of Object.keys(lookup)) delete lookup[k];
  for (const sec of D.sections) for (const s of sec.stories) lookup[s.id] = s;
}

function renderHeader() {
  $("today").textContent = new Date().toLocaleDateString("en-IN", { ...IST, weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("updated").textContent = `Updated ${istDate(D.generated_at, { hour: "numeric", minute: "2-digit" })} IST`;
  const keep = $("arch").value;
  $("arch").innerHTML = (D.briefings || []).map((b) => `<option value="${esc(b.file)}">${esc(istDate(b.date + "T12:00:00+05:30", { weekday: "short", day: "numeric", month: "short" }))} · ${b.mode === "morning" ? "Morning" : "Evening"}</option>`).join("") || `<option>None yet</option>`;
  if (keep && (D.briefings || []).some((b) => b.file === keep)) $("arch").value = keep;
  $("foot-stats").textContent = `${D.feeds.ok} of ${D.feeds.total} feeds working at the last update${D.feeds.failed.length ? ` (not responding: ${D.feeds.failed.join(", ")})` : ""}. ${D.politics_hidden} politics stories hidden.`;
}

let booted = false;
async function boot() {
  indexStories();
  renderHeader();
  renderBoard(D.markets || {});
  renderHot();
  const h = location.hash.slice(1);
  setSection(h || "markets", false);
  await loadBrief(D.latest_briefing);
  if (!booted) {
    booted = true;
    setInterval(refresh, 10 * 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  }
}

let lastCheck = Date.now();
async function refresh() {
  if (Date.now() - lastCheck < 2 * 60 * 1000) return;
  lastCheck = Date.now();
  try {
    const nd = await getJSON("data/latest.json");
    if (!nd || nd.generated_at === D.generated_at) return;
    const wasLatest = $("arch").value === D.latest_briefing;
    const newBrief = nd.latest_briefing !== D.latest_briefing;
    D = nd;
    indexStories();
    renderHeader();
    renderBoard(D.markets || {});
    renderHot();
    renderTabs();
    if (!document.querySelector(".item .exp")) renderList();
    if (newBrief && wasLatest) { $("arch").value = D.latest_briefing; loadBrief(D.latest_briefing); }
  } catch (e) { /* try again next time */ }
}

async function start() {
  let raw;
  try {
    raw = await fetchRaw("data/latest.json");
  } catch (e) {
    $("brief").innerHTML = `<div class="empty">Could not load the news data. Try refreshing in a minute.</div>`;
    return;
  }
  if (raw.locked === 1) {
    $("lockBtn").hidden = false;
    if (PW) {
      try { D = await unseal(raw, PW); } catch (e) { PW = null; forgetPassword(); }
    }
    if (!D) { showLock(raw); return; }
  } else {
    D = raw;
  }
  boot();
}

/* ---------------- events ---------------- */
$("tabs").addEventListener("click", (e) => {
  const t = e.target.closest(".tab");
  if (!t) return;
  state.q = ""; $("q").value = "";
  setSection(t.dataset.sec, true);
});
$("filters").addEventListener("click", (e) => {
  const f = e.target.closest(".f");
  if (!f) return;
  state.country = f.dataset.c; renderFilters(); renderList();
});
$("list").addEventListener("click", (e) => {
  const btn = e.target.closest("h3 button");
  if (!btn) return;
  const li = btn.closest(".item");
  const open = li.querySelector(".exp");
  if (open) { open.remove(); btn.setAttribute("aria-expanded", "false"); return; }
  const div = document.createElement("div");
  div.className = "exp";
  div.innerHTML = explainerHTML(lookup[li.dataset.id]);
  li.appendChild(div);
  btn.setAttribute("aria-expanded", "true");
});
document.addEventListener("click", (e) => {
  const c = e.target.closest(".chipb");
  if (c) openSheet(c.dataset.id);
  if (e.target.closest(".x")) $("sheet").close();
});
$("sheet").addEventListener("click", (e) => { if (e.target === $("sheet")) $("sheet").close(); });
let qt;
$("q").addEventListener("input", (e) => {
  clearTimeout(qt);
  qt = setTimeout(() => { state.q = e.target.value.trim(); renderSection(); }, 150);
});
for (const [id, v] of [["sTop", "top"], ["sNew", "new"]]) {
  $(id).addEventListener("click", () => {
    state.sort = v;
    $("sTop").setAttribute("aria-pressed", v === "top"); $("sNew").setAttribute("aria-pressed", v === "new");
    renderList();
  });
}
$("arch").addEventListener("change", (e) => loadBrief(e.target.value));
$("hot").addEventListener("click", (e) => {
  const b = e.target.closest(".hot-item");
  if (b) openSheet(b.dataset.id);
});
$("hotPause").addEventListener("click", () => {
  const paused = $("hot").classList.toggle("paused");
  $("hotPause").setAttribute("aria-pressed", paused);
  $("hotPause").setAttribute("aria-label", paused ? "Play moving headlines" : "Pause moving headlines");
  $("hotPause").innerHTML = paused
    ? '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>'
    : '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" rx="1" fill="currentColor"/><rect x="9.5" y="2" width="3.5" height="12" rx="1" fill="currentColor"/></svg>';
});
$("lockBtn").addEventListener("click", () => { forgetPassword(); location.reload(); });
window.addEventListener("hashchange", () => { const h = location.hash.slice(1); if (h && h !== state.sec) setSection(h, false); });

start();
}
