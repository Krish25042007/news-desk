{
/* ---------------- helpers ---------------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = (v, d = 2) => v == null || isNaN(v) ? "–" : Number(v).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
const sign = (v, d = 2) => v == null || isNaN(v) ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + nf(Math.abs(v), d);
const dir = (v) => v > 0 ? "up" : v < 0 ? "down" : "flat";
const pctTxt = (v) => v == null ? "–" : `${sign(v)}%`;
const IST = { timeZone: "Asia/Kolkata" };
const istDate = (iso, o) => new Date(iso).toLocaleString("en-IN", { ...IST, ...o });
const LONG = { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" };
const shortAgo = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 60) return `${Math.max(m, 1)}m`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h` : istDate(iso, { weekday: "short" });
};
const parseTrade = (s) => {
  const m = /^(\d{1,2})-(\w{3})-(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(s || "");
  if (!m) return null;
  const h = m[4] == null ? null : +m[4];
  return { day: `${+m[1]} ${m[2]}`, time: h == null ? "" : `${h % 12 || 12}:${m[5]} ${h < 12 ? "am" : "pm"}` };
};
const tradeDay = (s) => (parseTrade(s) || { day: s || "the last session" }).day;
const MODEL_NAMES = { "gemini-4-hydrogen": "Gemini 4 Hydrogen", "gemini-3.8-flash": "Gemini 3.8 Flash", "gemini-flash-latest": "Gemini Flash", "gemini-3.5-flash-lite": "Gemini 3.5 Flash Lite", "gemini-4-carbon": "Gemini 4 Carbon" };
const SHORT = { markets: "Markets", economy: "Economy", companies: "Companies", startups: "Startups", world: "World", global: "Global economy", commodities: "Commodities", india: "India", tech: "Tech", sports: "Sports", entertainment: "Entertainment" };

let D = null;          // latest.json
let B = null;          // briefing on screen
const lookup = {};     // story id -> story
const state = { view: "brief", sec: "markets", q: "", sort: "top", country: "", sel: null };
const wide = matchMedia("(min-width: 1100px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/* ---------------- market board ---------------- */
const price = (q) => {
  if (!q || q.price == null) return "–";
  return (q.unit === "₹" ? "₹" : q.unit === "$" ? "$" : "") + nf(q.price, 2);
};
const change = (q) => q.change == null && q.pct == null ? "" : `${q.change != null ? sign(q.change) + " " : ""}(${pctTxt(q.pct)})`;
const spot = (lo, hi, v) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100)).toFixed(1);
const hasRange = (lo, hi, v) => lo != null && hi != null && v != null && hi > lo;

function rng(label, lo, hi, v, note, page) {
  if (!hasRange(lo, hi, v)) return "";
  return `<div class="rng${page ? " page-rng" : ""}" role="img" aria-label="${esc(label)}: low ${nf(lo)}, high ${nf(hi)}, now ${nf(v)}">
    ${label ? `<div class="rng-top"><b>${esc(label)}</b><span>${esc(note || "")}</span></div>` : ""}
    <div class="rng-bar"><i style="left:${spot(lo, hi, v)}%"></i></div>
    <div class="rng-ends"><span>${nf(lo, lo < 100 ? 2 : 0)}</span><span>${nf(hi, hi < 100 ? 2 : 0)}</span></div></div>`;
}
function fromHigh(q) {
  if (!q || q.year_high == null || q.price == null) return "";
  const d = ((q.year_high - q.price) / q.year_high) * 100;
  return d < 0.5 ? "at its 52 week high" : `${nf(d, 1)}% below the high`;
}

function heroHTML(q, st) {
  if (!q) return `<p class="body-6 dim">Nifty data is not available right now. It returns with the next update.</p>`;
  const t = st && st.trade_date ? parseTrade(st.trade_date) : null;
  let breadth = "";
  if (q.advances != null && q.declines != null) {
    breadth = `<div class="rng"><div class="rng-top"><b>${q.advances} of ${q.advances + q.declines} stocks rose</b><span>${q.declines} fell</span></div>
      <div class="seg-bar" role="img" aria-label="${q.advances} Nifty stocks rose, ${q.declines} fell">
      <span style="flex:${q.advances};background:var(--b-up)"></span><span style="flex:${q.declines};background:var(--b-down)"></span></div></div>`;
  }
  const facts = [["1 week", q.week_pct], ["1 month", q.month_pct], ["1 year", q.year_pct]]
    .map(([l, v]) => `<div><dt>${l}</dt><dd class="${dir(v)}">${pctTxt(v)}</dd></div>`).join("");
  return `<div class="hq-head"><h2 class="title-1">Nifty 50</h2><span class="caption-2 dim">${t ? `NSE close, ${esc(t.day)}` : "NSE"}</span></div>
    <div class="hq-price"><p class="fig-xl">${nf(q.price)}</p><p class="title-2 ${dir(q.change)}">${change(q)}</p></div>
    ${rng("Day range", q.low, q.high, q.price, "")}
    ${rng("52 week range", q.year_low, q.year_high, q.price, fromHigh(q))}
    ${breadth}
    <dl class="facts">${facts}<div><dt>P/E</dt><dd>${q.pe ? nf(q.pe, 1) : "–"}</dd></div></dl>`;
}

function tileHTML(q, label) {
  if (!q) return `<div class="tile"><p class="caption-1 dim">${esc(label)}</p><p class="fig-md">–</p><p class="caption-2 dim">Not available right now</p></div>`;
  const unit = q.unit && q.unit !== "₹" && q.unit !== "$" ? `<span class="caption-2 dim">${esc(q.unit)}</span>` : "";
  let foot = "";
  if (hasRange(q.year_low, q.year_high, q.price)) foot = rng("52 week range", q.year_low, q.year_high, q.price, "");
  else if (q.week_pct != null) foot = `<p class="caption-2 dim"><span class="nw">1 week <span class="${dir(q.week_pct)}">${pctTxt(q.week_pct)}</span></span>${q.month_pct != null ? `, <span class="nw">1 month <span class="${dir(q.month_pct)}">${pctTxt(q.month_pct)}</span></span>` : ""}</p>`;
  else if (q.state) foot = `<p class="caption-2 dim">${/close/i.test(q.state) ? "Market closed" : "Trading now"}</p>`;
  return `<div class="tile"><div class="hq-head"><p class="caption-1 dim">${esc(label)}</p>${unit}</div>
    <p class="fig-md">${price(q)}</p><p class="body-5 ${dir(q.change ?? q.pct)}">${change(q)}</p><div class="foot-line">${foot}</div></div>`;
}

function stripHTML(m) {
  const I = m.indices || {};
  const c = (n) => (m.commodities || []).find((x) => x.name === n);
  const groups = [
    ["India", [I["NIFTY NEXT 50"], I["NIFTY MIDCAP 100"], I["NIFTY SMLCAP 100"], I["NIFTY FIN SERVICE"]]],
    ["World", (m.global || []).filter((x) => x.name !== "GIFT Nifty")],
    ["Commodities", ["Silver", "Brent crude", "WTI crude", "Natural gas", "Copper", "Bitcoin"].map(c)],
  ];
  return groups.map(([title, qs]) => {
    qs = qs.filter(Boolean);
    if (!qs.length) return "";
    return `<div class="grp"><h2>${title}</h2><div class="cells" tabindex="0" role="region" aria-label="${title} prices">${qs.map((q) => `<div class="cell" title="${esc(q.name)}${q.unit ? ` (${esc(q.unit)})` : ""}">
      <b>${esc(q.name)}</b><span>${price(q)} <span class="${dir(q.pct)}">${pctTxt(q.pct)}</span></span></div>`).join("")}</div></div>`;
  }).join("");
}

function statusHTML(st) {
  const open = /open/i.test(st.state || "") && !/close/i.test(st.state || "");
  const t = parseTrade(st.trade_date);
  return `<span class="pill${open ? " open" : ""}"><i></i>${open ? "Market open" : "Market closed"}${!open && t ? `, last trade ${esc(t.day)}${t.time ? ` ${esc(t.time)}` : ""}` : ""}</span>`;
}

function renderBoard(m) {
  const I = m.indices || {};
  const g = (n) => (m.global || []).find((x) => x.name === n);
  const c = (n) => (m.commodities || []).find((x) => x.name === n);
  $("hero").innerHTML = heroHTML(I["NIFTY 50"], m.status);
  $("tiles").innerHTML = [[I.SENSEX, "Sensex"], [I["NIFTY BANK"], "Bank Nifty"], [g("GIFT Nifty"), "GIFT Nifty"],
    [I["INDIA VIX"], "India VIX"], [c("USD/INR"), "USD/INR"], [c("Gold"), "Gold"]].map(([q, l]) => tileHTML(q, l)).join("");
  $("strip").innerHTML = stripHTML(m);
  $("status").innerHTML = statusHTML(m.status || {});
}

/* ---------------- briefing ---------------- */
function chips(ids) {
  const list = (ids || []).map((id) => [id, lookup[id] || (B && B.stories && B.stories[id])]).filter((x) => x[1]);
  if (!list.length) return "";
  const total = {}, seen = {};
  list.forEach(([, s]) => (total[s.source] = (total[s.source] || 0) + 1));
  return `<div class="src"><span class="vh">Sources:</span>${list.map(([id, s]) => {
    seen[s.source] = (seen[s.source] || 0) + 1;
    const label = total[s.source] > 1 ? `${s.source} ${seen[s.source]}` : s.source;
    return `<button class="chipb" data-id="${esc(id)}" title="${esc(s.title)}">${esc(label)}</button>`;
  }).join("")}</div>`;
}
const pts = (list) => list && list.length
  ? `<ul class="pts">${list.map((p) => `<li class="body-3">${esc(p.text)}${chips(p.ids)}</li>`).join("")}</ul>`
  : `<p class="body-6 mute">Nothing notable in today's sources.</p>`;

function sectorHead(secs) {
  if (!secs.length) return "Sectors";
  const top = secs[0], bot = secs[secs.length - 1];
  if (top.pct > 0 && bot.pct < 0) return `${top.name} led, ${bot.name} fell most`;
  return top.pct <= 0 ? `Every sector fell, ${bot.name} the most` : `Every sector rose, ${top.name} the most`;
}
function flowHead(fl) {
  const dii = fl.find((f) => f.who === "DII"), fii = fl.find((f) => f.who !== "DII");
  if (!dii || !fii) return "Money flows";
  return `Domestic funds ${dii.net >= 0 ? "bought" : "sold"}, foreign investors ${fii.net >= 0 ? "bought" : "sold"}`;
}
const flowWho = (f) => f.who === "DII" ? "Domestic funds (DII)" : "Foreign investors (FII)";
const dbar = (v, mx) => `<div class="dbar" aria-hidden="true"><span class="${v >= 0 ? "p" : "n"}" style="width:${((Math.abs(v || 0) / mx) * 50).toFixed(1)}%"></span></div>`;

function figsHTML(m) {
  const secs = (m.sectors || []).slice().sort((a, b) => (b.pct || 0) - (a.pct || 0));
  const mx = Math.max(0.5, ...secs.map((s) => Math.abs(s.pct || 0)));
  const bars = secs.length ? `<div class="bars">${secs.map((s) => `<span class="caption-2">${esc(s.name)}</span>${dbar(s.pct, mx)}<span class="caption-2 num ${dir(s.pct)}">${pctTxt(s.pct)}</span>`).join("")}</div>`
    : `<p class="body-6 mute">No sector data right now.</p>`;
  const fl = m.flows || [];
  const fx = Math.max(1, ...fl.map((f) => Math.abs(f.net || 0)));
  const flows = fl.map((f) => `<div class="flow"><div class="flow-top"><span class="title-4">${flowWho(f)}</span>
      <span class="body-5 num ${dir(f.net)}">${f.net >= 0 ? "bought" : "sold"} ₹${nf(Math.abs(f.net), 0)} cr net</span></div>
      ${dbar(f.net, fx)}<p class="caption-2 mute">Bought ₹${nf(f.buy, 0)} cr, sold ₹${nf(f.sell, 0)} cr</p></div>`).join("");
  const day = tradeDay((m.status || {}).trade_date);
  return `<div class="figs"><div><h3 class="title-3">${esc(sectorHead(secs))}</h3><p class="caption-2 mute sub">Sector indices, change on ${esc(day)}</p>${bars}</div>
    <div><h3 class="title-3">${esc(flowHead(fl))}</h3><p class="caption-2 mute sub">Cash market, ${esc(fl[0] ? tradeDay(fl[0].date) : "latest day")}</p>
      <div class="flowbox">${flows || `<p class="body-6 mute">No flow data right now.</p>`}</div>
      <p class="caption-2 mute note">Prices from NSE, Moneycontrol, Business Insider and CoinGecko. Gold and silver are international prices in US$ per ounce.</p></div></div>`;
}

const chainHTML = (c) => `<div class="chain">
  <div class="st"><b>Cause</b>${esc(c.cause)}<span class="tip"></span></div>
  <div class="st"><b>Effect</b>${esc(c.effect)}<span class="tip"></span></div>
  <div class="st end"><b>For India</b>${esc(c.india_impact)}</div>${chips(c.ids)}</div>`;

function renderBrief(b) {
  B = b;
  const v = $("v-brief");
  if (!b) {
    v.innerHTML = `<div class="b-grid"><div><div class="empty"><h2 class="heading-6">No briefing yet today</h2>
      <p class="body-6 mute">The morning briefing arrives after 7 AM and the evening one after 4 PM. Live headlines are under Markets and the other sections.</p></div>
      ${figsHTML(D.markets || {})}</div></div>`;
    return;
  }
  const x = b.brief;
  const by = `${b.mode === "morning" ? "Morning briefing, before the market opens" : "Evening briefing, after the close"}. Written ${istDate(b.generated_at, LONG)} IST by ${MODEL_NAMES[b.model] || b.model}, using only the linked stories.`;
  const panes = [["Government and policy", x.policy], ["Companies and founders", x.corporate], ["Commodities and bullion", x.commodities]];
  if ((x.followups || []).length) panes.push(["Following up from the last briefing", x.followups]);
  const world = x.world || [];
  const wc = world.length % 3 === 0 ? "" : world.length % 2 === 0 ? " c2" : "";
  v.innerHTML = `
    <div class="b-grid">
      <div>
        <p class="caption-2 mute byline">${esc(by)}</p>
        <h1 class="heading-3 grad">${esc(x.headline)}</h1>
        <p class="body-7 dek">${esc(x.summary)}</p>
        <article class="story rv">
          <h2 class="heading-5">${esc((x.market && x.market.title) || "The market")}</h2>
          ${((x.market && x.market.paragraphs) || []).map((p) => `<p class="body-3">${esc(p)}</p>`).join("")}
          ${figsHTML(D.markets || {})}
        </article>
      </div>
      <aside class="rail">
        <section class="rv"><h2 class="heading-6">What to watch</h2>${pts(x.watch)}</section>
        <section class="rv"><h2 class="heading-6">What's driving markets</h2>${pts(x.drivers)}</section>
      </aside>
    </div>
    <section class="chains rv"><h2 class="heading-5">Cause and effect</h2>
      <p class="caption-2 mute">How today's events can reach Indian markets, step by step.</p>
      ${(x.chains || []).length ? x.chains.map(chainHTML).join("") : `<p class="body-6 mute">No clear chains in today's stories.</p>`}</section>
    <div class="quad${panes.length % 3 === 0 ? "" : " c2"} rv">${panes.map(([t, list]) => `<section class="pane"><h2 class="heading-6">${t}</h2>${pts(list)}</section>`).join("")}</div>
    <section class="world-wrap rv"><h2 class="heading-5">Around the world</h2>
      ${world.length ? `<div class="world${wc}">${world.map((w) => `<div class="region"><h3 class="title-1">${esc(w.region)}</h3>${pts(w.points)}</div>`).join("")}</div>` : `<p class="body-6 mute">No world roundup in this briefing.</p>`}</section>`;
  reveal(v);
}

/* ---------------- prices view ---------------- */
const td = (v, cls = "") => `<td class="${cls} ${dir(v)}">${pctTxt(v)}</td>`;
const rcell = (lo, hi, v, cls = "") => `<td class="rcell ${cls}">${hasRange(lo, hi, v) ? rng("", lo, hi, v, "", true) : "–"}</td>`;
const verb = (q) => !q ? "" : !q.pct ? `${q.name} flat` : `${q.name} ${q.pct > 0 ? "up" : "down"} ${nf(Math.abs(q.pct))}%`;

function renderPrices(m) {
  const I = m.indices || {}, st = m.status || {};
  const t = parseTrade(st.trade_date);
  const order = ["NIFTY 50", "SENSEX", "NIFTY NEXT 50", "NIFTY BANK", "NIFTY FIN SERVICE", "NIFTY MIDCAP 100", "NIFTY SMLCAP 100", "INDIA VIX"];
  const ix = order.map((k) => I[k]).filter(Boolean);
  const n = I["NIFTY 50"];
  const ixHead = n ? `Nifty ${n.pct >= 0 ? "rose" : "fell"} ${nf(Math.abs(n.pct))}% and sits ${fromHigh(n).replace("at its", "at the")}` : "Indian indices";
  const secs = (m.sectors || []).slice().sort((a, b) => (b.pct || 0) - (a.pct || 0));
  const mx = Math.max(0.5, ...secs.map((s) => Math.abs(s.pct || 0)));
  const fl = m.flows || [];
  const gl = m.global || [];
  const glUp = gl.filter((q) => q.pct > 0).length;
  const cm = m.commodities || [];
  const c = (k) => cm.find((q) => q.name === k);
  $("v-prices").innerHTML = `
    <div class="p-head"><h1 class="heading-4">Prices and market data</h1>
      <p class="caption-2 mute">Indian indices from NSE${t ? ` for the session of ${esc(t.day)}${t.time ? `, ${esc(t.time)}` : ""}` : ""}. World markets and commodities as last reported. The magenta dot marks today's level between the low and the high.</p></div>
    <section class="p-sec"><h2 class="heading-6">${esc(ixHead)}</h2><p class="caption-2 mute">Indian indices</p>
      <div class="scroll" tabindex="0" role="region" aria-label="Indian indices table"><table><thead><tr><th>Index</th><th>Last</th><th class="lo">Change</th><th>Day</th><th class="lo">Day range</th><th>52 week range</th><th class="lo">1 week</th><th>1 month</th><th>1 year</th><th class="lo">P/E</th></tr></thead>
      <tbody>${ix.map((q) => `<tr><td>${esc(q.name)}</td><td>${nf(q.price)}</td><td class="lo ${dir(q.change)}">${sign(q.change)}</td>${td(q.pct)}${rcell(q.low, q.high, q.price, "lo")}${rcell(q.year_low, q.year_high, q.price)}${td(q.week_pct, "lo")}${td(q.month_pct)}${td(q.year_pct)}<td class="lo">${q.pe ? nf(q.pe, 1) : "–"}</td></tr>`).join("")}</tbody></table></div></section>
    <section class="p-sec"><h2 class="heading-6">${esc(sectorHead(secs))}</h2><p class="caption-2 mute">Sector indices, sorted by today's move</p>
      <div class="scroll" tabindex="0" role="region" aria-label="Sector indices table"><table><thead><tr><th>Sector</th><th>Last</th><th>Today</th><th class="lo">1 week</th><th>1 month</th><th>1 year</th><th class="lo">52 week range</th><th class="lo">P/E</th></tr></thead>
      <tbody>${secs.map((s) => `<tr><td>${esc(s.name)}</td><td>${nf(s.price)}</td><td class="dcell"><div class="tw">${dbar(s.pct, mx)}<span class="${dir(s.pct)}">${pctTxt(s.pct)}</span></div></td>${td(s.week_pct, "lo")}${td(s.month_pct)}${td(s.year_pct)}${rcell(s.year_low, s.year_high, s.price, "lo")}<td class="lo">${s.pe ? nf(s.pe, 1) : "–"}</td></tr>`).join("") || `<tr><td colspan="8">No sector data right now.</td></tr>`}</tbody></table></div></section>
    <section class="p-sec"><h2 class="heading-6">${esc(flowHead(fl))}</h2><p class="caption-2 mute">Institutional money in the cash market, ${esc(fl[0] ? tradeDay(fl[0].date) : "latest day")}</p>
      <div class="flowcards">${fl.map((f) => `<div class="fcard"><p class="title-3">${flowWho(f)}</p>
        <p class="fig-md ${dir(f.net)}">${f.net >= 0 ? "+" : "−"}₹${nf(Math.abs(f.net), 0)} cr</p><p class="caption-2 mute">Net ${f.net >= 0 ? "buying" : "selling"}</p>
        <dl><div><dt>Bought</dt><dd>₹${nf(f.buy, 0)} cr</dd></div><div><dt>Sold</dt><dd>₹${nf(f.sell, 0)} cr</dd></div></dl></div>`).join("") || `<p class="body-6 mute">No flow data right now.</p>`}</div></section>
    <div class="p-two">
      <section class="p-sec"><h2 class="heading-6">${gl.length ? `${glUp} of ${gl.length} world indices rose` : "World markets"}</h2><p class="caption-2 mute">World markets, last close or live level</p>
        <div class="scroll" tabindex="0" role="region" aria-label="World markets table"><table><thead><tr><th>Index</th><th class="lo">Region</th><th>Last</th><th>Day</th><th class="lo">1 week</th><th>1 month</th></tr></thead>
        <tbody>${gl.map((q) => `<tr><td>${esc(q.name)}</td><td class="lo">${esc(q.region || "")}</td><td>${nf(q.price)}</td>${td(q.pct)}${td(q.week_pct, "lo")}${td(q.month_pct)}</tr>`).join("")}</tbody></table></div></section>
      <section class="p-sec"><h2 class="heading-6">${esc([verb(c("Gold")), verb(c("Brent crude"))].filter(Boolean).join(", ") || "Commodities and currency")}</h2><p class="caption-2 mute">Commodities and currency</p>
        <div class="scroll" tabindex="0" role="region" aria-label="Commodities and currency table"><table><thead><tr><th>Name</th><th class="lo">Unit</th><th>Last</th><th class="lo">Change</th><th>Day</th></tr></thead>
        <tbody>${cm.map((q) => `<tr><td>${esc(q.name)}</td><td class="lo">${esc(q.unit || "")}</td><td>${price(q)}</td><td class="lo ${dir(q.change)}">${sign(q.change)}</td>${td(q.pct)}</tr>`).join("")}</tbody></table></div></section>
    </div>`;
}

/* ---------------- story explainer ---------------- */
function exHTML(s, mode) {
  const e = s.explainer || (B && B.explainers && B.explainers[s.id]);
  let h = `<div class="ex"><p class="ex-src">${esc(s.source)}, ${esc(istDate(s.published, LONG))} IST</p>`;
  if (mode) h += `<h2 class="heading-5 ex-title"${mode === "sheet" ? ' id="sheetTitle"' : ""}>${esc(s.title)}</h2>`;
  if (e) {
    h += `<h3 class="title-3">What happened</h3>${(e.what || []).map((p) => `<p class="body-3">${esc(p)}</p>`).join("")}`;
    if (e.why) h += `<h3 class="title-3">Why it matters</h3><p class="body-3">${esc(e.why)}</p>`;
    if (e.impact) h += `<div class="impact"><h3 class="title-3">Market impact</h3><p class="body-3">${esc(e.impact)}</p></div>`;
    if (e.numbers && e.numbers.length) h += `<h3 class="title-3">Key numbers</h3><ul class="nums">${e.numbers.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    h += `<p class="caption-2 mute note">AI explainer written from the ${esc(e.from || "article")}${e.via ? ` (${esc(e.via)})` : ""}.</p>`;
  } else {
    h += `<p class="body-3">${esc(s.summary || "")}</p><p class="caption-2 mute note">No AI explainer for this story. Explainers are written for the most important stories in each briefing.</p>`;
  }
  const others = (s.sources || []).filter((o) => o.link !== s.link);
  if (others.length) h += `<p class="caption-2 mute alsos">Also covered by ${others.map((o) => `<a href="${esc(o.link)}" target="_blank" rel="noopener">${esc(o.source)}</a>`).join(", ")}</p>`;
  h += `<a class="read" href="${esc(s.link)}" target="_blank" rel="noopener">Read the full article on ${esc(s.source)} <i class="ph ph-arrow-up-right" aria-hidden="true"></i></a></div>`;
  return h;
}

function openSheet(id) {
  const s = lookup[id] || (B && B.stories && B.stories[id] && { id, ...B.stories[id] });
  if (!s) return;
  $("sheet-body").innerHTML = `<button class="x" aria-label="Close"><i class="ph ph-x" aria-hidden="true"></i></button>${exHTML(s, "sheet")}`;
  const dlg = $("sheet");
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
}

/* ---------------- news sections ---------------- */
function currentStories() {
  let list;
  if (state.q) {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    const seen = new Set();
    list = [];
    for (const sec of D.sections) for (const s of sec.stories) {
      const t = `${s.title} ${s.summary} ${s.source}`.toLowerCase();
      if (!seen.has(s.id) && words.every((w) => t.includes(w))) { seen.add(s.id); list.push(s); }
    }
  } else {
    list = (D.sections.find((s) => s.id === state.sec) || { stories: [] }).stories.slice();
    if (state.country) list = list.filter((s) => (s.countries || []).includes(state.country));
  }
  return state.sort === "new" ? list.sort((a, b) => new Date(b.published) - new Date(a.published)) : list.sort((a, b) => b.score - a.score);
}

function renderFilters() {
  const sec = D.sections.find((s) => s.id === state.sec);
  if (state.q || !sec || !sec.stories.some((s) => (s.countries || []).length)) { $("filters").innerHTML = ""; return; }
  const count = {};
  sec.stories.forEach((s) => (s.countries || []).forEach((c) => (count[c] = (count[c] || 0) + 1)));
  const names = Object.keys(count).sort((a, b) => count[b] - count[a]);
  $("filters").innerHTML = [`<button class="f" data-c="" aria-pressed="${!state.country}">All countries</button>`]
    .concat(names.map((c) => `<button class="f" data-c="${esc(c)}" aria-pressed="${state.country === c}">${esc(c)} ${count[c]}</button>`)).join("");
}

const itemHTML = (s) => `<li class="story-i" data-id="${esc(s.id)}">
  <button class="s-btn"${wide.matches ? (s.id === state.sel ? ' aria-current="true"' : "") : ' aria-expanded="false"'}>
    <span class="s-time" title="${esc(istDate(s.published, LONG))} IST">${esc(shortAgo(s.published))}</span>
    <span><span class="s-title">${esc(s.title)}</span>
      <span class="s-meta"><span>${esc(s.source)}</span>${s.sources.length > 1 ? `<span>+${s.sources.length - 1} more ${s.sources.length > 2 ? "sources" : "source"}</span>` : ""}${s.explainer ? `<span class="badge">Explained</span>` : ""}${s.top ? `<span class="badge ghost">Top story</span>` : ""}</span>
      ${s.summary ? `<span class="s-sum">${esc(s.summary)}</span>` : ""}</span>
  </button></li>`;

function renderReader() {
  const s = state.sel && lookup[state.sel];
  $("reader").innerHTML = s ? exHTML(s, "reader") : `<p class="body-6 mute">Pick a story on the left to read its explainer here.</p>`;
  $("reader").scrollTop = 0;
}

function renderNews() {
  const sec = D.sections.find((s) => s.id === state.sec);
  const list = currentStories();
  $("newsTitle").textContent = state.q ? "Search results" : sec ? sec.title : "News";
  $("newsCount").textContent = state.q
    ? `${list.length} ${list.length === 1 ? "story matches" : "stories match"} “${state.q}” across all sections`
    : `${list.length} stories, updated ${istDate(D.generated_at, { hour: "numeric", minute: "2-digit" })} IST`;
  renderFilters();
  if (wide.matches && (!state.sel || !list.some((s) => s.id === state.sel))) {
    const first = list.find((s) => s.explainer) || list[0];
    state.sel = first ? first.id : null;
  }
  $("list").innerHTML = list.length ? list.map(itemHTML).join("")
    : state.q ? `<li class="empty"><h2 class="heading-6">No stories match “${esc(state.q)}”</h2><p class="body-6 mute">Try a company name or a shorter word.</p></li>`
    : `<li class="empty"><h2 class="heading-6">No stories here right now</h2><p class="body-6 mute">New headlines arrive every 30 minutes.</p></li>`;
  if (wide.matches) renderReader();
}

/* ---------------- navigation ---------------- */
const currentId = () => state.view === "news" ? state.sec : state.view;
function navItems() {
  return [{ id: "brief", label: "Briefing" }, { id: "prices", label: "Prices" }]
    .concat(D.sections.map((s) => ({ id: s.id, label: SHORT[s.id] || s.title, count: s.stories.length })));
}
function renderNav() {
  const items = navItems(), cur = currentId();
  const cr = (i) => i.id === cur ? ' aria-current="page"' : "";
  $("navLinks").innerHTML = items.map((i) => `<a href="#${esc(i.id)}"${cr(i)}>${esc(i.label)}</a>`).join("");
  $("menuLinks").innerHTML = items.map((i, n) => `<li style="--i:${n}"><a href="#${esc(i.id)}"${cr(i)}>${esc(i.label)}${i.count != null ? `<span>${i.count} stories</span>` : ""}</a></li>`).join("");
  $("navCurrent").textContent = (items.find((i) => i.id === cur) || items[0]).label;
}
function setMenu(open) {
  $("navToggle").setAttribute("aria-expanded", String(open));
  const m = $("menu");
  if (open) {
    // pin the bar to the top first, so the close button sits above the list
    const gap = document.querySelector(".nav").getBoundingClientRect().top - 12;
    if (gap > 0) scrollBy({ top: gap, behavior: "instant" });
    m.hidden = false; requestAnimationFrame(() => m.classList.add("open")); document.documentElement.style.overflow = "hidden"; }
  else { m.classList.remove("open"); m.hidden = true; document.documentElement.style.overflow = ""; }
}
function show(scroll) {
  $("v-brief").hidden = state.view !== "brief";
  $("v-prices").hidden = state.view !== "prices";
  $("v-news").hidden = state.view !== "news";
  if (state.view === "prices") renderPrices(D.markets || {});
  if (state.view === "news") renderNews();
  renderNav();
  if (scroll) {
    const top = $("main").getBoundingClientRect().top + scrollY - 72;
    if (scrollY > top) scrollTo({ top, behavior: calm.matches ? "auto" : "smooth" });
  }
}
function route(scroll) {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h === "prices") state.view = "prices";
  else if (D.sections.some((s) => s.id === h)) {
    state.view = "news";
    if (state.sec !== h) { state.sec = h; state.country = ""; state.sel = null; }
  } else state.view = "brief";
  show(scroll);
}

/* ---------------- reveal on scroll (landing-page-design B7) ---------------- */
let io = null;
function reveal(root) {
  if (calm.matches || !("IntersectionObserver" in window)) return;
  if (!io) io = new IntersectionObserver((entries) => entries.forEach((en) => {
    if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
  }), { rootMargin: "0px 0px -6% 0px" });
  root.querySelectorAll(".rv").forEach((el) => { el.classList.add("pre"); io.observe(el); });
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
      $("lockErr").textContent = "Wrong password. Check it and try again.";
    }
    $("unlock").disabled = false;
  };
}

/* ---------------- hot ticker ---------------- */
function renderHot() {
  const ids = (D.hot || []).filter((id) => lookup[id]);
  if (!ids.length) { $("hotbar").hidden = true; return; }
  const item = (id, copy) => {
    const s = lookup[id];
    const fresh = Date.now() - new Date(s.published) < 2 * 3600e3;
    return `<button class="hot-item" data-id="${esc(id)}"${copy ? ' tabindex="-1" aria-hidden="true"' : ""}>${fresh ? '<span class="new">New</span>' : ""}<b>${esc(s.source)}</b><span>${esc(s.title)}</span></button>`;
  };
  $("hot").innerHTML = ids.map((id) => item(id, false)).join("") + ids.map((id) => item(id, true)).join("");
  $("hotbar").hidden = false;
  requestAnimationFrame(() => $("hot").style.setProperty("--dur", `${Math.max(30, Math.round($("hot").scrollWidth / 2 / 70))}s`));
}

/* ---------------- loading ---------------- */
async function loadBrief(file) {
  if (!file) { renderBrief(null); return; }
  try {
    renderBrief(await getJSON(`data/briefings/${file}`));
  } catch (e) {
    $("v-brief").innerHTML = `<div class="empty"><h2 class="heading-6">Couldn't open this briefing</h2><p class="body-6 mute">Pick another one from the list at the top, or refresh the page.</p></div>`;
  }
}
function indexStories() {
  for (const k of Object.keys(lookup)) delete lookup[k];
  for (const sec of D.sections) for (const s of sec.stories) lookup[s.id] = s;
}
function renderHeader() {
  $("today").textContent = new Date().toLocaleDateString("en-IN", { ...IST, weekday: "long", day: "numeric", month: "long" });
  $("updated").textContent = `, updated ${istDate(D.generated_at, { hour: "numeric", minute: "2-digit" })} IST`;
  const keep = $("arch").value;
  $("arch").innerHTML = (D.briefings || []).map((b) => `<option value="${esc(b.file)}">${esc(istDate(b.date + "T12:00:00+05:30", { weekday: "short", day: "numeric", month: "short" }))}, ${b.mode === "morning" ? "morning" : "evening"} briefing</option>`).join("") || `<option value="">No briefings yet</option>`;
  if (keep && (D.briefings || []).some((b) => b.file === keep)) $("arch").value = keep;
  const f = D.feeds || { ok: 0, total: 0, failed: [] };
  $("foot-stats").textContent = `${f.ok} of ${f.total} feeds answered at the last update${f.failed.length ? ` (not responding: ${f.failed.join(", ")})` : ""}. ${D.politics_hidden || 0} politics stories hidden.`;
}

let booted = false;
async function boot() {
  indexStories();
  renderHeader();
  renderBoard(D.markets || {});
  renderHot();
  route(false);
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
    renderNav();
    if (state.view === "prices") renderPrices(D.markets || {});
    if (state.view === "news" && !document.querySelector(".exp")) renderNews();
    if (newBrief && wasLatest) { $("arch").value = D.latest_briefing; loadBrief(D.latest_briefing); }
  } catch (e) { /* try again at the next check */ }
}

async function start() {
  let raw;
  try {
    raw = await fetchRaw("data/latest.json");
  } catch (e) {
    $("v-brief").innerHTML = `<div class="empty"><h2 class="heading-6">Couldn't load the news</h2><p class="body-6 mute">Check your connection, then refresh the page.</p></div>`;
    $("hero").innerHTML = ""; $("tiles").innerHTML = "";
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
$("filters").addEventListener("click", (e) => {
  const f = e.target.closest(".f");
  if (!f) return;
  state.country = f.dataset.c; state.sel = null; renderNews();
});
$("list").addEventListener("click", (e) => {
  const btn = e.target.closest(".s-btn");
  if (!btn) return;
  const li = btn.closest(".story-i");
  const id = li.dataset.id;
  if (wide.matches) {
    state.sel = id;
    document.querySelectorAll(".s-btn[aria-current]").forEach((b) => b.removeAttribute("aria-current"));
    btn.setAttribute("aria-current", "true");
    renderReader();
    return;
  }
  const open = li.querySelector(".exp");
  if (open) { open.remove(); btn.setAttribute("aria-expanded", "false"); return; }
  const div = document.createElement("div");
  div.className = "exp";
  div.innerHTML = exHTML(lookup[id], false);
  li.appendChild(div);
  btn.setAttribute("aria-expanded", "true");
});
wide.addEventListener("change", () => { if (D && state.view === "news") renderNews(); });
document.addEventListener("click", (e) => {
  const c = e.target.closest(".chipb");
  if (c) openSheet(c.dataset.id);
  if (e.target.closest(".x")) $("sheet").close();
  if (e.target.closest("#menu a")) setMenu(false);
});
$("sheet").addEventListener("click", (e) => { if (e.target === $("sheet")) $("sheet").close(); });
$("navToggle").addEventListener("click", () => setMenu($("navToggle").getAttribute("aria-expanded") !== "true"));
$("menu").addEventListener("click", (e) => { if (e.target === $("menu")) setMenu(false); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("menu").hidden) { setMenu(false); $("navToggle").focus(); } });
let qt;
$("q").addEventListener("input", (e) => {
  clearTimeout(qt);
  qt = setTimeout(() => { state.q = e.target.value.trim(); state.sel = null; renderNews(); }, 150);
});
for (const [id, v] of [["sTop", "top"], ["sNew", "new"]]) {
  $(id).addEventListener("click", () => {
    state.sort = v;
    $("sTop").setAttribute("aria-pressed", v === "top"); $("sNew").setAttribute("aria-pressed", v === "new");
    renderNews();
  });
}
$("arch").addEventListener("change", (e) => {
  if (state.view !== "brief") location.hash = "brief";
  loadBrief(e.target.value);
});
$("hot").addEventListener("click", (e) => {
  const b = e.target.closest(".hot-item");
  if (b) openSheet(b.dataset.id);
});
$("hotPause").addEventListener("click", () => {
  const paused = $("hot").classList.toggle("paused");
    $("hotPause").setAttribute("aria-label", paused ? "Play moving headlines" : "Pause moving headlines");
  $("hotPause").innerHTML = `<i class="ph ph-${paused ? "play" : "pause"}" aria-hidden="true"></i>`;
});
$("lockBtn").addEventListener("click", () => { forgetPassword(); location.reload(); });
window.addEventListener("hashchange", () => { if (D) route(true); });

start();
}
