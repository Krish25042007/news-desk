{
"use strict";
/* News Desk. The page follows the reader's trading day in India time.
   House rules: .claude/skills/news-desk-design/SKILL.md */

/* ---------------- helpers ---------------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ok = (v) => v != null && v !== "" && !isNaN(v);
const nf = (v, d = 2) => !ok(v) ? "–" : Number(v).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
const sign = (v, d = 2) => !ok(v) ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + nf(Math.abs(v), d);
const pctTxt = (v) => !ok(v) ? "–" : `${sign(v)}%`;
const dir = (v) => !ok(v) ? "flat" : v > 0 ? "up" : v < 0 ? "down" : "flat";
const TZ = "Asia/Kolkata";
const istFmt = (d, o) => new Date(d).toLocaleString("en-IN", { timeZone: TZ, ...o });
const LONG = { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" };
const MODEL_NAMES = { "gemini-4-hydrogen": "Gemini 4 Hydrogen", "gemini-3.8-flash": "Gemini 3.8 Flash", "gemini-flash-latest": "Gemini Flash", "gemini-3.5-flash-lite": "Gemini 3.5 Flash Lite", "gemini-4-carbon": "Gemini 4 Carbon" };
const SHORT = { markets: "Markets", economy: "Economy", companies: "Companies", startups: "Startups", world: "World", global: "Global economy", commodities: "Commodities", india: "India", tech: "Tech", sports: "Sports", entertainment: "Entertainment" };

/* ---------------- India time ---------------- */
function parts(date, zone) {
  const o = {};
  for (const p of new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" }).formatToParts(date)) o[p.type] = p.value;
  return o;
}
function istNow(date = new Date()) {
  const p = parts(date, TZ);
  return { iso: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute, date };
}
const offset = (zone, date) => {
  const p = parts(date, zone);
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - date.getTime()) / 60000);
};
// minute of the India day at which a local exchange time falls today (handles summer time abroad)
const toIST = (zone, h, m, date) => (((h * 60 + m - offset(zone, date) + 330) % 1440) + 1440) % 1440;
const noon = (iso) => new Date(`${iso}T12:00:00+05:30`);
const addDays = (iso, n) => { const d = noon(iso); d.setUTCDate(d.getUTCDate() + n); return istNow(d).iso; };
const weekday = (iso) => noon(iso).getUTCDay();
const dayTxt = (iso, o = { weekday: "short", day: "numeric", month: "short" }) => istFmt(noon(iso), o).replace(",", "");
const ampm = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : null; };
const span = (mins) => {
  mins = Math.max(0, Math.round(mins));
  if (mins < 60) return `${mins} min`;
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
  if (d) return `${d} ${d === 1 ? "day" : "days"}${h ? ` ${h} h` : ""}`;
  return `${h} h${m ? ` ${m} min` : ""}`;
};
const MON = "JanFebMarAprMayJunJulAugSepOctNovDec";
const parseTrade = (s) => {
  const m = /^(\d{1,2})-(\w{3})-(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(s || "");
  const mo = m ? MON.indexOf(m[2]) / 3 + 1 : 0;
  if (!m || mo < 1) return null;
  return { iso: `${m[3]}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}`, min: m[4] == null ? null : +m[4] * 60 + +m[5] };
};
function relDay(iso, t = istNow()) {
  if (iso === t.iso) return "Today";
  if (iso === addDays(t.iso, 1)) return "Tomorrow";
  if (iso === addDays(t.iso, -1)) return "Yesterday";
  return dayTxt(iso);
}
const when = (e) => `${relDay(e.date).replace(/^(Today|Tomorrow|Yesterday)$/, (w) => w.toLowerCase())}${e.time ? ` at ${ampm(toMin(e.time))}` : ""}`;

/* ---------------- data ---------------- */
let D = null;            // latest.json
let B = null;            // briefing on screen
let briefFile = null;
const lookup = {};
const S = { view: "today", sec: "markets", q: "", sort: "top", country: "", sel: null, cal: "all", sme: false };
const wide = matchMedia("(min-width: 1100px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const M = () => (D && D.markets) || {};
const idx = (k) => (M().indices || {})[k];
const glob = (n) => (M().global || []).find((x) => x.name === n);
const com = (n) => (M().commodities || []).find((x) => x.name === n);
const fxr = (c) => ((D && D.fx) || []).find((r) => r.code === c);
const usd = () => fxr("USD") || (com("USD/INR") && { ...com("USD/INR"), code: "USD", name: "US dollar", unit: 1 });
const cal = () => (D && D.calendar) || [];
const flow = (who) => (M().flows || []).find((f) => (who === "DII" ? f.who === "DII" : f.who !== "DII"));
const story = (id) => lookup[id] || (B && B.stories && B.stories[id] && { id, ...B.stories[id] });
const isSme = (e) => e.kind === "ipo" && /\bSME\b/.test(e.title);
const lastSession = () => { const t = parseTrade((M().status || {}).trade_date); return t ? t.iso : null; };

/* ---------------- the trading day ---------------- */
const PRE = 540, OPEN = 555, CLOSE = 930;
const holidays = () => new Map(cal().filter((e) => e.kind === "holiday").map((e) => [e.date, e.title.replace(/^Market holiday:\s*/i, "")]));
const trading = (iso, hol) => weekday(iso) % 6 !== 0 && !hol.has(iso);
function nextTrading(iso, hol) {
  let d = iso;
  for (let i = 0; i < 14; i++) { d = addDays(d, 1); if (trading(d, hol)) return d; }
  return addDays(iso, 1);
}
function modeAt(t = istNow()) {
  const hol = holidays();
  const nx = nextTrading(t.iso, hol);
  const nxTxt = nx === addDays(t.iso, 1) ? "tomorrow" : istFmt(noon(nx), { weekday: "long", day: "numeric", month: "short" }).replace(",", "");
  const until = (iso, min) => { let n = 0, d = t.iso; while (d < iso && n < 30) { d = addDays(d, 1); n++; } return n * 1440 + min - t.min; };
  if (!trading(t.iso, hol)) {
    if (hol.has(t.iso)) return { key: "holiday", title: "Market holiday", sub: `NSE and BSE are shut for ${hol.get(t.iso)}. Trading resumes ${nxTxt} at 9:15 am, in ${span(until(nx, OPEN))}.` };
    return { key: "weekend", title: "Weekend", sub: `Markets reopen ${nxTxt} at 9:15 am, in ${span(until(nx, OPEN))}.` };
  }
  if (t.min < PRE) return { key: "before", title: "Before the bell", sub: `The market opens at 9:15 am, in ${span(OPEN - t.min)}.` };
  if (t.min < OPEN) return { key: "auction", title: "Opening auction", sub: `NSE is matching opening orders. Trading starts at 9:15 am, in ${span(OPEN - t.min)}.` };
  if (t.min < CLOSE) return { key: "open", title: "Market open", sub: `The market closes at 3:30 pm, in ${span(CLOSE - t.min)}.` };
  return { key: "after", title: "After the close", sub: `The market closed at 3:30 pm. Next session ${nxTxt} at 9:15 am.` };
}

function sessions(t) {
  const d = t.date;
  const seg = (a, b) => (b > a ? [[a, b]] : [[a, 1440], [0, b]]);
  return [
    { id: "gift", sh: "GIFT", lg: "GIFT Nifty", zone: TZ, segs: [[390, 940], [995, 1440], [0, 165]] },
    { id: "asia", sh: "Asia", lg: "Tokyo, Hong Kong, Shanghai", zone: "Asia/Tokyo", segs: seg(toIST("Asia/Tokyo", 9, 0, d), toIST("Asia/Hong_Kong", 16, 0, d)) },
    { id: "india", sh: "India", lg: "India, 9:15 am to 3:30 pm", zone: TZ, segs: [[OPEN, CLOSE]] },
    { id: "europe", sh: "Europe", lg: "London, Frankfurt, Paris", zone: "Europe/London", segs: seg(toIST("Europe/London", 8, 0, d), toIST("Europe/London", 16, 30, d)) },
    { id: "us", sh: "US", lg: "New York", zone: "America/New_York", segs: seg(toIST("America/New_York", 9, 30, d), toIST("America/New_York", 16, 0, d)) },
  ];
}
function isOn(s, t, hol) {
  if (!s.segs.some(([a, b]) => t.min >= a && t.min < b)) return false;
  if (s.id === "india") return trading(t.iso, hol);
  if (s.id === "gift") return weekday(t.min < 165 ? addDays(t.iso, -1) : t.iso) % 6 !== 0;
  const wd = parts(t.date, s.zone).weekday;
  return wd !== "Sat" && wd !== "Sun";
}
function timedToday(t) {
  const groups = [];
  for (const e of cal()) {
    if (e.date !== t.iso || !e.time || e.impact !== "high") continue;
    const min = toMin(e.time);
    const g = groups.find((x) => x.min === min && x.region === e.region);
    if (g) g.n++; else groups.push({ min, region: e.region, title: e.title, n: 1 });
  }
  return groups.sort((a, b) => a.min - b.min);
}
function nextBig(t = istNow()) {
  return cal().find((e) => e.impact === "high" && ["central bank", "macro", "holiday"].includes(e.kind)
    && (e.date > t.iso || (e.date === t.iso && e.time && toMin(e.time) > t.min)));
}

let lastMode = null;
function renderDay(draw) {
  const t = istNow(), hol = holidays(), mode = modeAt(t);
  $("mode").textContent = mode.title;
  let sub = mode.sub;
  const st = parseTrade((M().status || {}).trade_date);
  if (mode.key === "open" && st && st.iso === t.iso && st.min != null) sub += ` Prices as of ${ampm(st.min)}.`;
  $("modeSub").textContent = sub;

  const P = (m) => `${(m / 14.4).toFixed(3)}%`;
  const open = [];
  const rows = sessions(t).map((s, r) => {
    const on = isOn(s, t, hol);
    if (on) open.push(s.lg.replace(/, 9:15.*/, ""));
    const pre = s.id === "india" ? `<span class="bd pre" style="left:${P(PRE)};width:${P(OPEN - PRE)};--r:${r}"></span>` : "";
    return `<div class="rrow">${pre}${s.segs.map(([a, b], i) => `<span class="bd${on && t.min >= a && t.min < b ? " on" : ""}" style="left:${P(a)};width:${P(b - a)};--r:${r}">${i === 0
      ? `<span class="sh">${esc(s.sh)}</span><span class="lg">${esc(s.lg)}</span>` : ""}</span>`).join("")}</div>`;
  }).join("");
  const grid = [0, 180, 360, 540, 720, 900, 1080, 1260, 1440].map((m) => `<i class="gl" style="left:${P(m)}"></i>`).join("");
  const axis = [0, 180, 360, 540, 720, 900, 1080, 1260, 1440].map((m, i) => `<span style="left:${P(m)}"${i % 2 ? ' class="odd"' : ""}>${m === 1440 ? "12 am" : ampm(m).replace(":00", "")}</span>`).join("");
  const today = timedToday(t);
  const pins = today.map((g) => `<i class="pin" style="left:${P(g.min)}"></i>`).join("");
  $("rail").innerHTML = `<div class="rpins">${pins}</div><div class="rail-rows">${grid}${rows}</div><div class="raxis">${axis}</div>
    <div class="now${t.min > 1230 ? " flip" : ""}" style="left:${P(t.min)}"><b>${ampm(t.min)}</b></div>`;
  $("rail").setAttribute("aria-label", `Trading sessions in India time. It is ${ampm(t.min)}. ${open.length ? `Open now: ${open.join(", ")}.` : "No major market is open now."} India trades 9:15 am to 3:30 pm.`);
  if (draw && !calm.matches) {
    $("rail").classList.remove("draw");
    void $("rail").offsetWidth;
    $("rail").classList.add("draw");
  }
  if (today.length) {
    $("pins").innerHTML = today.slice(0, 5).map((g) => `<li${g.min < t.min ? ' class="mute"' : ""}><b>${ampm(g.min)}</b><span>${esc(g.title)}${g.n > 1 ? ` and ${g.n - 1} more` : ""}</span></li>`).join("");
  } else {
    const nx = D && nextBig(t);
    $("pins").innerHTML = nx ? `<li>Next big event: <span>${esc(nx.title)}</span> <b>${esc(when(nx))}</b></li>` : "";
  }
  const changed = lastMode && lastMode !== mode.key;
  lastMode = mode.key;
  return changed;
}

/* ---------------- shared pieces ---------------- */
const spot = (lo, hi, v) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100)).toFixed(1);
const hasRange = (lo, hi, v) => ok(lo) && ok(hi) && ok(v) && hi > lo;
function rng(label, lo, hi, v, note, d = 2) {
  if (!hasRange(lo, hi, v)) return "";
  return `<div class="rng" role="img" aria-label="${esc(label || "Range")}: low ${nf(lo, d)}, high ${nf(hi, d)}, now ${nf(v, d)}">
    ${label ? `<div class="rng-top"><b class="title-4">${esc(label)}</b><span>${esc(note || "")}</span></div>` : ""}
    <div class="rng-bar"><i style="left:${spot(lo, hi, v)}%"></i></div>
    <div class="rng-ends"><span>${nf(lo, d)}</span><span>${nf(hi, d)}</span></div></div>`;
}
function fromHigh(q) {
  if (!q || !ok(q.year_high) || !ok(q.price) || q.year_high <= 0) return "";
  const d = ((q.year_high - q.price) / q.year_high) * 100;
  return d < 0.5 ? "At its 52 week high" : `${nf(d, 1)}% below its 52 week high`;
}
const dbar = (v, mx) => `<div class="dbar" aria-hidden="true"><span class="${v >= 0 ? "p" : "n"}" style="width:calc(${((Math.abs(v || 0) / mx) * 50).toFixed(1)}% - 1px)"></span></div>`;
const chgTxt = (q) => !q ? "" : ok(q.change) ? `${sign(q.change)} (${pctTxt(q.pct)})` : pctTxt(q.pct);
const flowWho = (f) => f.who === "DII" ? "Domestic funds" : "Foreign investors";

function chips(ids) {
  const list = (ids || []).map((id) => [id, story(id)]).filter((x) => x[1]);
  if (!list.length) return "";
  const total = {}, seen = {};
  list.forEach(([, s]) => (total[s.source] = (total[s.source] || 0) + 1));
  return `<span class="src"><span class="vh">Sources: </span>${list.map(([id, s]) => {
    seen[s.source] = (seen[s.source] || 0) + 1;
    const label = total[s.source] > 1 ? `${s.source} ${seen[s.source]}` : s.source;
    return `<button type="button" class="chip" data-id="${esc(id)}" aria-label="${esc(label)}: ${esc(s.title)}">${esc(label)}</button>`;
  }).join(", ")}</span>`;
}
const pts = (list, none = "Nothing notable in today's sources.") => list && list.length
  ? `<ul class="pts">${list.map((p) => `<li class="body-3">${esc(p.text)} ${chips(p.ids)}</li>`).join("")}</ul>`
  : `<p class="body-6 mute">${esc(none)}</p>`;

function sectorHead(secs) {
  if (!secs.length) return "Sectors";
  const top = secs[0], bot = secs[secs.length - 1];
  if (top.pct > 0 && bot.pct < 0) return `${top.name} led, ${bot.name} fell most`;
  if (top.pct > 0) return bot.pct > 0 ? `Every sector rose, ${top.name} the most` : `${top.name} led, none fell`;
  if (bot.pct < 0) return top.pct < 0 ? `Every sector fell, ${bot.name} the most` : `${bot.name} fell most, none rose`;
  return "Sectors were flat";
}
function flowHead(fl) {
  const dii = fl.find((f) => f.who === "DII"), fii = fl.find((f) => f.who !== "DII");
  if (!dii || !fii) return "Money flows";
  return `Domestic funds ${dii.net >= 0 ? "bought" : "sold"}, foreign investors ${fii.net >= 0 ? "bought" : "sold"}`;
}
const sortedSectors = () => (M().sectors || []).filter((s) => ok(s.pct)).sort((a, b) => b.pct - a.pct);

function evRow(e, showDay) {
  const tm = toMin(e.time);
  const t = showDay ? `${esc(relDay(e.date))}${tm != null ? `<br>${ampm(tm)}` : ""}` : tm == null ? "All day" : ampm(tm);
  const src = e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener noreferrer">${esc(e.source)}</a>` : esc(e.source);
  return `<li class="ev${e.impact === "high" ? " hi" : ""}"><span class="t${showDay ? " two" : ""}">${t}</span>
    <p class="title-3">${e.impact === "high" ? '<span class="vh">Big event: </span>' : ""}${esc(e.title)}</p>
    ${e.detail ? `<p class="d body-6">${esc(e.detail)}</p>` : ""}
    <p class="meta caption-5">${esc(e.region)}, ${src}${e.ids && e.ids.length ? ` ${chips(e.ids)}` : ""}</p></li>`;
}
const evList = (evs, showDay, compact) => `<ul class="evs${compact ? " compact" : ""}">${evs.map((e) => evRow(e, showDay)).join("")}</ul>`;

/* ---------------- today: lead figures ---------------- */
const fig = (label, value, chg, cls, note) => `<div class="fig"><dt class="title-5">${esc(label)}</dt><dd class="v heading-5">${value}</dd>
  <dd class="c body-5 ${cls || "flat"}">${chg || "&nbsp;"}</dd>${note ? `<dd class="n caption-5">${note}</dd>` : ""}</div>`;
const missing = (label) => fig(label, "–", "Not available now", "flat");
const liveNote = (q, closed) => !q ? "" : /open/i.test(q.state || "") && !/close/i.test(q.state || "") ? "Trading now" : closed;
const fIndex = (label, q, note) => !q || !ok(q.price) ? missing(label) : fig(label, nf(q.price), chgTxt(q), dir(q.pct), esc(note || ""));
function fCom(label, q, unit) {
  if (!q || !ok(q.price)) return missing(label);
  return fig(label, `$${nf(q.price, q.price >= 1000 ? 0 : 2)}`, chgTxt(q), dir(q.pct), unit);
}
function fRupee() {
  const r = usd();
  if (!r || !ok(r.price)) return missing("Rupee per dollar");
  const w = (v) => v > 0 ? "weaker" : v < 0 ? "stronger" : "flat";
  return fig("Rupee per dollar", `₹${nf(r.price)}`, ok(r.pct) ? `${nf(Math.abs(r.pct))}% ${w(r.pct)} today` : "", dir(-(r.pct || 0)),
    ok(r.week_pct) ? `${nf(Math.abs(r.week_pct))}% ${w(r.week_pct)} this week` : "");
}
function fFlow(who) {
  const f = flow(who);
  const label = who === "DII" ? "Domestic funds" : "Foreign investors";
  if (!f || !ok(f.net)) return missing(label);
  const d = parseTrade(f.date);
  return fig(label, `${f.net >= 0 ? "+" : "−"}₹${nf(Math.abs(f.net), 0)} cr`, f.net >= 0 ? "Net buyers" : "Net sellers", dir(f.net), d ? `Cash market, ${esc(dayTxt(d.iso))}` : "Cash market");
}
function fBreadth() {
  const n = idx("NIFTY 50");
  if (!n || !ok(n.advances) || !ok(n.declines)) return missing("Nifty breadth");
  return fig("Nifty breadth", `${n.advances} of ${n.advances + n.declines}`, "stocks rose", dir(n.advances - n.declines), `${n.declines} fell`);
}
function fSectors() {
  const secs = sortedSectors();
  if (!secs.length) return missing("Sectors");
  const top = secs[0], bot = secs[secs.length - 1];
  return fig("Strongest sector", esc(top.name), pctTxt(top.pct), dir(top.pct), `Weakest: ${esc(bot.name)} ${pctTxt(bot.pct)}`);
}
function fVix() {
  const v = idx("INDIA VIX");
  if (!v || !ok(v.price)) return missing("India VIX");
  const mood = v.price < 13 ? "calm" : v.price < 20 ? "normal" : v.price < 25 ? "nervous" : "fearful";
  return fig("India VIX", nf(v.price), chgTxt(v), "flat", `Fear gauge, ${mood}`);
}
function fWeek(label, q) {
  if (!q || !ok(q.price)) return missing(label);
  const ls = lastSession();
  return fig(label, nf(q.price), ok(q.week_pct) ? `${pctTxt(q.week_pct)} this week` : chgTxt(q), dir(ok(q.week_pct) ? q.week_pct : q.pct),
    ok(q.pct) ? `${pctTxt(q.pct)} on ${esc(ls ? dayTxt(ls, { weekday: "long" }) : "the last day")}` : "");
}
function leadFigs(k) {
  const n = idx("NIFTY 50");
  if (k === "before" || k === "auction") return [
    fIndex("GIFT Nifty", glob("GIFT Nifty"), liveNote(glob("GIFT Nifty"), "Last trade")),
    fIndex("S&P 500", glob("S&P 500"), liveNote(glob("S&P 500"), "New York close")),
    fIndex("Nasdaq", glob("Nasdaq"), liveNote(glob("Nasdaq"), "New York close")),
    fIndex("Nikkei 225", glob("Nikkei 225"), liveNote(glob("Nikkei 225"), "Tokyo close")),
    fCom("Brent crude", com("Brent crude"), "Per barrel"), fRupee()];
  if (k === "open") return [fIndex("Nifty 50", n, fromHigh(n)), fIndex("Sensex", idx("SENSEX")), fIndex("Bank Nifty", idx("NIFTY BANK"), fromHigh(idx("NIFTY BANK"))), fVix(), fBreadth(), fRupee()];
  if (k === "after") return [fIndex("Nifty 50", n, fromHigh(n)), fFlow("FII"), fFlow("DII"), fBreadth(), fSectors(), fRupee()];
  return [fWeek("Nifty 50", n), fWeek("Sensex", idx("SENSEX")), fFlow("FII"), fCom("Gold", com("Gold"), "Per ounce, international"), fCom("Brent crude", com("Brent crude"), "Per barrel"), fRupee()];
}

/* ---------------- today: the desk note, written from the numbers ---------------- */
function deskNote(k, t = istNow()) {
  const out = [];
  const n = idx("NIFTY 50");
  const abs = (v) => nf(Math.abs(v));
  const breadth = (q, up) => {
    if (!q || !ok(q.advances) || !ok(q.declines)) return "";
    const a = q.advances, all = q.advances + q.declines;
    const agree = (q.pct >= 0) === (a >= all / 2);
    return agree ? `, with ${a} of ${all} Nifty stocks ${up ? "up" : "higher"}` : `, though only ${a} of ${all} Nifty stocks rose`;
  };
  if (k === "before" || k === "auction" || k === "weekend" || k === "holiday") {
    if ((k === "weekend" || k === "holiday") && n && ok(n.week_pct)) out.push(`The Nifty ended the week ${n.week_pct >= 0 ? "up" : "down"} ${abs(n.week_pct)}% at ${nf(n.price)}.`);
    const sp = glob("S&P 500"), nq = glob("Nasdaq");
    if (sp && nq && ok(sp.pct) && ok(nq.pct)) {
      let day = "in its last session";
      if (sp.updated) {
        const ny = parts(new Date(sp.updated), "America/New_York");
        const nyIso = `${ny.year}-${ny.month}-${ny.day}`;
        day = (k === "before" || k === "auction") && nyIso === addDays(t.iso, -1) ? "overnight" : `on ${istFmt(noon(nyIso), { weekday: "long" })}`;
      }
      if (sp.pct * nq.pct > 0) out.push(`Wall Street ${sp.pct > 0 ? "rose" : "fell"} ${day}: the Nasdaq ${sp.pct > 0 ? "gained" : "lost"} ${abs(nq.pct)}% and the S&P 500 ${abs(sp.pct)}%.`);
      else out.push(`Wall Street was mixed ${day}, with the S&P 500 at ${pctTxt(sp.pct)} and the Nasdaq at ${pctTxt(nq.pct)}.`);
    }
    const g = glob("GIFT Nifty");
    if (g && ok(g.pct) && (k === "before" || k === "auction")) {
      const a = Math.abs(g.pct);
      const start = a < 0.25 ? "a flat start" : a < 0.75 ? `a slightly ${g.pct > 0 ? "higher" : "lower"} start` : `a ${g.pct > 0 ? "higher" : "lower"} start`;
      out.push(`GIFT Nifty is ${abs(g.pct)}% ${g.pct >= 0 ? "higher" : "lower"}, which points to ${start} for the Nifty.`);
    }
  } else if (k === "open") {
    if (n && ok(n.pct)) out.push(`The Nifty is ${n.pct >= 0 ? "up" : "down"} ${abs(n.pct)}% at ${nf(n.price)}${breadth(n, true)}.`);
    const v = idx("INDIA VIX");
    if (v && ok(v.pct) && v.pct >= 5) out.push(`India VIX is up ${abs(v.pct)}% at ${nf(v.price)}, so traders are paying more for protection.`);
    else if (v && ok(v.price) && v.price >= 20) out.push(`India VIX is at ${nf(v.price)}, a nervous level.`);
  } else {
    if (n && ok(n.pct)) out.push(`The Nifty closed ${n.pct >= 0 ? "up" : "down"} ${abs(n.pct)}% at ${nf(n.price)}${breadth(n, false)}.`);
    const fii = flow("FII"), dii = flow("DII");
    if (fii && dii && ok(fii.net) && ok(dii.net)) out.push(`Foreign investors were net ${fii.net >= 0 ? "buyers" : "sellers"} of ₹${nf(Math.abs(fii.net), 0)} crore and domestic funds net ${dii.net >= 0 ? "buyers" : "sellers"} of ₹${nf(Math.abs(dii.net), 0)} crore.`);
  }
  if (k === "open" || k === "after") {
    const secs = sortedSectors();
    if (secs.length > 1 && secs[0].pct !== secs[secs.length - 1].pct) out.push(`${esc(secs[0].name)} led at ${pctTxt(secs[0].pct)} and ${esc(secs[secs.length - 1].name)} lagged at ${pctTxt(secs[secs.length - 1].pct)}.`);
  }
  const br = com("Brent crude");
  if (br && ok(br.pct) && Math.abs(br.pct) >= 1) out.push(`Brent ${br.pct > 0 ? "rose" : "fell"} ${abs(br.pct)}% to $${nf(br.price)} a barrel, which usually ${br.pct > 0 ? "adds to India's import bill and weighs on the rupee" : "eases India's import bill and helps the rupee"}.`);
  const keep = out.slice(0, 3);
  const nx = nextBig(t);
  if (nx) keep.push(`Next big event: <b>${esc(nx.title)}</b>, ${esc(when(nx))}.`);
  return keep.join(" ");
}

/* ---------------- today: the briefing in the reader's order ---------------- */
const part = (title, sub, body) => `<section class="part"><div class="part-side"><h3 class="title-1">${esc(title)}</h3>${sub ? `<p class="caption-5 mute">${esc(sub)}</p>` : ""}</div><div class="part-body">${body}</div></section>`;
const block = (title, body) => `<div><h4 class="title-3 sub-h">${esc(title)}</h4>${body}</div>`;

function lastSessionPart(x, k) {
  const n = idx("NIFTY 50");
  const prose = x && x.market ? `<div class="prose"><h4 class="title-2">${esc(x.market.title || "The market")}</h4>${(x.market.paragraphs || []).map((p) => `<p class="body-3">${esc(p)}</p>`).join("")}</div>` : "";
  let figs = "";
  if (n) {
    let breadth = "";
    if (ok(n.advances) && ok(n.declines)) breadth = `<div class="rng" role="img" aria-label="${n.advances} Nifty stocks rose and ${n.declines} fell">
      <div class="rng-top"><b class="title-4">${n.advances} of ${n.advances + n.declines} Nifty stocks rose</b><span>${n.declines} fell</span></div>
      <div class="split"><span class="a" style="flex:${n.advances}"></span><span class="b" style="flex:${n.declines}"></span></div></div>`;
    figs = `<div class="stack">${rng("Nifty day range", n.low, n.high, n.price, `${nf(n.price)} ${k === "open" ? "now" : "close"}`)}${rng("Nifty 52 week range", n.year_low, n.year_high, n.price, fromHigh(n))}${breadth}</div>`;
  }
  const secs = sortedSectors();
  const mx = Math.max(0.5, ...secs.map((s) => Math.abs(s.pct)));
  const bars = secs.length ? `<div><h4 class="title-3 sub-h">${esc(sectorHead(secs))}</h4><div class="bars">${secs.map((s) => `<span>${esc(s.name)}</span>${dbar(s.pct, mx)}<span class="num ${dir(s.pct)}">${pctTxt(s.pct)}</span>`).join("")}</div></div>`
    : `<p class="body-6 mute">Sector data is not available right now.</p>`;
  const ls = lastSession();
  return part(k === "open" ? "This session" : "Last session", ls ? `${dayTxt(ls, { weekday: "long", day: "numeric", month: "short" })}, NSE` : "NSE", prose + `<div class="cols">${figs}${bars}</div>`);
}
function expectPart(x) {
  const t = istNow();
  const nx = nextTrading(t.iso, holidays());
  const evs = cal().filter((e) => e.date >= t.iso && e.date <= nx && !isSme(e));
  const label = nx === addDays(t.iso, 1) ? "On the calendar today and tomorrow" : `On the calendar until ${istFmt(noon(nx), { weekday: "long" })}`;
  return part("What to expect", "", (x ? block("What to watch", pts(x.watch)) : "")
    + block(label, evs.length ? evList(evs.slice(0, 8), true) + (evs.length > 8 ? `<p class="more"><a class="linkish" href="#calendar">${evs.length - 8} more on the calendar</a></p>` : "")
      : `<p class="body-6 mute">Nothing scheduled. The full calendar is under <a class="linkish" href="#calendar">Calendar</a>.</p>`));
}
function chainsPart(x) {
  if (!x || !(x.chains || []).length) return "";
  return part("Cause and effect", "How events can reach Indian markets", x.chains.map((c) => `<div class="chain"><div class="steps">
    <div class="step"><b>Cause</b><p class="body-3">${esc(c.cause)}</p></div>
    <div class="step"><b>Effect</b><p class="body-3">${esc(c.effect)}</p></div>
    <div class="step india"><b>For India</b><p class="body-3">${esc(c.india_impact)}</p></div></div>${chips(c.ids)}</div>`).join(""));
}
function flowsPart(x) {
  const fl = M().flows || [];
  const mx = Math.max(1, ...fl.map((f) => Math.abs(f.net || 0)));
  const flows = fl.length ? `<div class="flows">${fl.map((f) => `<div><div class="flow-top"><span class="title-4">${flowWho(f)}</span><span class="num ${dir(f.net)}">${f.net >= 0 ? "+" : "−"}₹${nf(Math.abs(f.net), 0)} cr</span></div>
      ${dbar(f.net, mx)}<p class="caption-5 mute">Bought ₹${nf(f.buy, 0)} cr, sold ₹${nf(f.sell, 0)} cr</p></div>`).join("")}</div>`
    : `<p class="body-6 mute">Flow data is not available right now.</p>`;
  const v = idx("INDIA VIX");
  const vix = v && ok(v.price) ? rng(`India VIX at ${nf(v.price)}`, v.year_low, v.year_high, v.price, "52 week range") || `<p class="body-6">India VIX is at ${nf(v.price)} (${pctTxt(v.pct)}).</p>` : "";
  const d = fl[0] && parseTrade(fl[0].date);
  return part("Sentiment and flows", d ? `Cash market, ${dayTxt(d.iso)}` : "", (x ? block("What's driving markets", pts(x.drivers)) : "")
    + `<div class="cols"><div class="stack"><h4 class="title-3">${esc(flowHead(fl))}</h4>${flows}</div><div class="stack">${vix}<p class="caption-5 mute">India VIX measures how much movement traders expect in the Nifty over the next 30 days. Below 13 is calm, above 20 is nervous.</p></div></div>`);
}
function companiesPart(x) {
  const t = istNow();
  const res = cal().filter((e) => (e.kind === "results" || e.kind === "corporate") && e.date >= t.iso && e.date <= addDays(t.iso, 21));
  const ipo = cal().filter((e) => e.kind === "ipo" && !isSme(e) && e.date >= t.iso && e.date <= addDays(t.iso, 7));
  return part("Companies", "", (x ? pts(x.corporate) : "") + `<div class="cols">
    ${block("Results in the next three weeks", res.length ? evList(res.slice(0, 6), true, true) : `<p class="body-6 mute">No Nifty 500 company has a results board meeting in the next three weeks.</p>`)}
    ${block("IPOs this week", ipo.length ? evList(ipo.slice(0, 6), true, true) : `<p class="body-6 mute">No mainboard IPO opens or closes this week.</p>`)}</div>`);
}
function policyPart(x) {
  const t = istNow();
  const rbi = cal().find((e) => e.kind === "central bank" && e.region === "India" && e.date >= t.iso);
  return part("Government, RBI and SEBI", "", (x ? pts(x.policy) : "") + (rbi ? `<p class="body-6">Next RBI policy decision: <b class="title-4">${esc(dayTxt(rbi.date, { weekday: "long", day: "numeric", month: "long" }))}${rbi.time ? `, ${ampm(toMin(rbi.time))}` : ""}</b>.</p>` : ""));
}
function worldTable(names) {
  const rows = names.map((n) => glob(n) || com(n)).filter(Boolean);
  if (!rows.length) return "";
  return `<div class="scroll" tabindex="0" role="region" aria-label="World markets and commodities"><table class="tbl"><thead><tr><th>Market</th><th>Last</th><th>Day</th><th class="lo">1 week</th></tr></thead>
    <tbody>${rows.map((q) => `<tr><td>${esc(q.name)}${q.unit && q.unit !== "₹" ? `<span class="sm">${esc(q.unit)}</span>` : q.region ? `<span class="sm">${esc(q.region)}</span>` : ""}</td><td>${nf(q.price)}</td><td class="${dir(q.pct)}">${pctTxt(q.pct)}</td><td class="lo ${dir(q.week_pct)}">${pctTxt(q.week_pct)}</td></tr>`).join("")}</tbody></table></div>`;
}
function worldPart(x) {
  const regions = x && (x.world || []).length ? `<div class="cols">${x.world.map((w) => block(w.region, pts(w.points))).join("")}</div>` : "";
  const commod = x && (x.commodities || []).length ? block("Bullion, oil and metals", pts(x.commodities)) : "";
  return part("World and bullion", "", regions + commod + worldTable(["Dow Jones", "S&P 500", "Nasdaq", "FTSE 100", "DAX", "Nikkei 225", "Hang Seng", "Gold", "Silver", "Brent crude"]));
}
const rupeeCls = (v) => dir(-(v || 0));
function rupeeMini() {
  const rows = ["USD", "EUR", "GBP", "JPY", "AED"].map(fxr).filter(Boolean);
  if (!rows.length) return part("The rupee", "", `<p class="body-6 mute">Currency rates are not available right now.</p>`);
  return part("The rupee", "Rupees per unit", `<div class="scroll" tabindex="0" role="region" aria-label="Rupee against major currencies"><table class="tbl"><thead><tr><th>Currency</th><th>Rupees</th><th>Day</th><th>1 week</th><th class="lo">1 year</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(r.name)}${r.unit > 1 ? `<span class="sm">per ${r.unit}</span>` : ""}</td><td>₹${nf(r.price)}</td><td class="${rupeeCls(r.pct)}">${pctTxt(r.pct)}</td><td class="${rupeeCls(r.week_pct)}">${pctTxt(r.week_pct)}</td><td class="lo ${rupeeCls(r.year_pct)}">${pctTxt(r.year_pct)}</td></tr>`).join("")}</tbody></table></div>
    <p class="caption-5 mute">A rise means the currency got dearer, so it shows in red: the rupee lost ground. <a class="linkish" href="#rupee">Open the rupee page</a></p>`);
}
function comingPart() {
  const t = istNow();
  const evs = cal().filter((e) => e.date > t.iso && e.date <= addDays(t.iso, 7) && (e.kind === "news" || (e.impact === "high" && e.kind !== "ipo")));
  return part("Coming up", "Big events in the next seven days", (evs.length ? evList(evs.slice(0, 10), true) : `<p class="body-6 mute">No big event in the next seven days.</p>`)
    + `<p class="more"><a class="linkish" href="#calendar">Open the full calendar</a></p>`);
}
function byline(b) {
  const n = Object.keys(b.stories || {}).length;
  return `${b.mode === "morning" ? "Morning briefing, before the market opens" : "Evening briefing, after the close"}. Written ${istFmt(b.generated_at, LONG)} by ${MODEL_NAMES[b.model] || b.model}${n ? ` from ${n} linked stories` : ""}.`;
}
function renderToday() {
  const k = modeAt().key;
  const x = B && B.brief;
  const note = deskNote(k);
  let h = `<dl class="figs">${leadFigs(k).join("")}</dl>${note ? `<p class="note">${note}</p>` : ""}`;
  if (B && D.latest_briefing && briefFile !== D.latest_briefing) {
    h += `<div class="old"><p class="body-6">You are reading an older briefing, from ${esc(istFmt(B.generated_at, LONG))}.</p><button type="button" class="btn-line" id="toLatest">Back to the latest</button></div>`;
  }
  const list = D.briefings || [];
  const pick = list.length ? `<label class="sel"><span class="vh">Choose a briefing</span><select id="arch">${list.map((b) => `<option value="${esc(b.file)}"${b.file === briefFile ? " selected" : ""}>${esc(dayTxt(b.date))}, ${b.mode === "morning" ? "morning" : "evening"} briefing</option>`).join("")}</select><svg class="i" aria-hidden="true"><use href="#i-caret"/></svg></label>` : "";
  h += x ? `<header class="brief-head"><div class="brief-meta"><p class="caption-5 mute">${esc(byline(B))}</p>${pick}</div><h2 class="heading-4">${esc(x.headline)}</h2><p class="body-3 dek">${esc(x.summary)}</p></header>`
    : `<header class="brief-head">${pick ? `<div class="brief-meta"><span></span>${pick}</div>` : ""}<h2 class="heading-5">No briefing yet today</h2><p class="body-6 mute">The morning briefing arrives after 7 am and the evening one after 4 pm. The figures, calendar and rupee on this page are live.</p></header>`;
  h += lastSessionPart(x, k) + expectPart(x) + chainsPart(x) + flowsPart(x) + companiesPart(x) + policyPart(x) + worldPart(x) + rupeeMini() + comingPart();
  if (x && (x.followups || []).length) h += part("Following up", "From the last briefing", pts(x.followups));
  $("v-today").innerHTML = h;
}

/* ---------------- calendar ---------------- */
const CAL_TABS = [["all", "Everything"], ["big", "Big events"], ["india", "India"], ["world", "World"], ["ipo", "IPOs"], ["results", "Results"]];
const monday = (iso) => addDays(iso, -((weekday(iso) + 6) % 7));
function renderCalendar() {
  const t = istNow();
  const all = cal().filter((e) => e.date >= t.iso);
  const smeN = all.filter(isSme).length;
  let list = all.filter((e) => S.sme || !isSme(e));
  const f = S.cal;
  if (f === "big") list = list.filter((e) => e.impact === "high");
  else if (f === "india") list = list.filter((e) => e.region === "India");
  else if (f === "world") list = list.filter((e) => e.region !== "India");
  else if (f === "ipo") list = list.filter((e) => e.kind === "ipo");
  else if (f === "results") list = list.filter((e) => e.kind === "results" || e.kind === "corporate");
  const thisWk = monday(t.iso);
  const wkName = (w) => w === thisWk ? "This week" : w === addDays(thisWk, 7) ? "Next week" : `Week of ${dayTxt(w, { day: "numeric", month: "long" })}`;
  let body = "", wk = null, day = null;
  for (const e of list) {
    const w = monday(e.date);
    if (e.date !== day && day) body += "</ul></section>";
    if (w !== wk) { body += `<h3 class="wk heading-6">${esc(wkName(w))}</h3>`; wk = w; }
    if (e.date !== day) {
      const rel = e.date === t.iso ? "Today" : e.date === addDays(t.iso, 1) ? "Tomorrow" : "";
      body += `<section class="cday"><h4 class="title-2 dh">${esc(dayTxt(e.date, { weekday: "long", day: "numeric", month: "long" }))}${rel ? `<span class="rel">${rel}</span>` : ""}</h4><ul class="evs">`;
      day = e.date;
    }
    body += evRow(e, false);
  }
  if (day) body += "</ul></section>";
  $("v-calendar").innerHTML = `<div class="vhead"><h2 class="heading-4">Calendar</h2>
      <p class="body-6 mute">Results of Nifty 500 companies, IPOs on NSE, RBI and Fed decisions, market holidays and the biggest data releases from the US, Europe, the UK, Japan and China. Times are India time. A magenta square marks a big event.</p></div>
    <div class="cal-tools"><div class="tabs" role="group" aria-label="Show events">${CAL_TABS.map(([id, l]) => `<button type="button" data-cal="${id}" aria-pressed="${S.cal === id}">${l}</button>`).join("")}</div>
      ${smeN ? `<label class="check"><input type="checkbox" id="smeBox"${S.sme ? " checked" : ""}> Show ${smeN} SME IPO dates</label>` : ""}</div>
    ${body || `<div class="empty"><h3 class="heading-6">Nothing here</h3><p class="body-6 mute">${all.length ? "No events match this filter. Try Everything." : "The calendar fills from NSE, the Fed, the RBI and Forex Factory at each update."}</p></div>`}`;
}

/* ---------------- rupee ---------------- */
function renderRupee() {
  const rows = (D && D.fx) || [];
  const v = $("v-rupee");
  if (!rows.length) { v.innerHTML = `<div class="vhead"><h2 class="heading-4">The rupee</h2></div><div class="empty"><h3 class="heading-6">No currency rates right now</h3><p class="body-6 mute">They come back with the next update, within 30 minutes.</p></div>`; return; }
  const u = fxr("USD");
  const lead = [];
  if (u && ok(u.price)) {
    lead.push(`One US dollar costs <b>₹${nf(u.price)}</b>.`);
    if (ok(u.week_pct)) {
      let s = `The rupee is ${nf(Math.abs(u.week_pct))}% ${u.week_pct > 0 ? "weaker" : "stronger"} against the dollar this week`;
      if (ok(u.year_high) && u.year_high > 0) {
        const d = ((u.year_high - u.price) / u.year_high) * 100;
        s += d < 0.3 ? ", at its weakest level of the past year" : `, ${nf(d, 1)}% away from its weakest level of the past year (₹${nf(u.year_high)})`;
      }
      lead.push(`${s}.`);
    }
    const others = rows.filter((r) => r.code !== "USD" && ok(r.week_pct)).sort((a, b) => Math.abs(b.week_pct) - Math.abs(a.week_pct));
    if (others[0] && Math.abs(others[0].week_pct) >= 0.3) {
      const o = others[0];
      lead.push(`Against the ${o.name === "Euro" ? "euro" : esc(o.name)} it is ${nf(Math.abs(o.week_pct))}% ${o.week_pct > 0 ? "weaker" : "stronger"}.`);
    }
  }
  v.innerHTML = `<div class="vhead"><h2 class="heading-4">The rupee</h2><p class="fx-lead">${lead.join(" ")}</p>
      <p class="caption-5 mute">Rupees per unit of each currency. A rise means that currency got dearer, so it shows in red: the rupee lost ground. On the range bars the rupee is strongest on the left.</p></div>
    <div class="scroll" tabindex="0" role="region" aria-label="Rupee against seven currencies"><table class="tbl">
      <thead><tr><th>Currency</th><th>Rupees</th><th>Day</th><th>1 week</th><th class="lo">1 month</th><th class="lo">1 year</th><th class="lo">52 week range</th><th class="lo txt">Source</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.name)}<span class="sm">${r.unit > 1 ? `per ${r.unit}, ` : ""}${esc(r.code)}</span></td><td>₹${nf(r.price)}</td>
        <td class="${rupeeCls(r.pct)}">${pctTxt(r.pct)}</td><td class="${rupeeCls(r.week_pct)}">${pctTxt(r.week_pct)}</td><td class="lo ${rupeeCls(r.month_pct)}">${pctTxt(r.month_pct)}</td><td class="lo ${rupeeCls(r.year_pct)}">${pctTxt(r.year_pct)}</td>
        <td class="lo rcell">${rng("", r.year_low, r.year_high, r.price, "") || "–"}</td><td class="lo txt caption-5">${esc(r.source)}</td></tr>`).join("")}</tbody></table></div>
    <p class="caption-5 mute" style="margin-top:16px">Business Insider for live rates, the European Central Bank's daily reference rates (via Frankfurter) for history. The UAE dirham is pegged at 3.6725 to the dollar, so its rate follows the dollar.</p>`;
}

/* ---------------- prices ---------------- */
const td = (v, cls = "") => `<td class="${cls} ${dir(v)}">${pctTxt(v)}</td>`;
const rcell = (lo, hi, v, cls = "") => `<td class="rcell ${cls}">${rng("", lo, hi, v, "") || "–"}</td>`;
const verb = (q) => !q || !ok(q.pct) ? "" : !q.pct ? `${q.name} flat` : `${q.name} ${q.pct > 0 ? "up" : "down"} ${nf(Math.abs(q.pct))}%`;
const table = (label, head, body) => `<div class="scroll" tabindex="0" role="region" aria-label="${esc(label)}"><table class="tbl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
function renderPrices() {
  const m = M(), I = m.indices || {};
  const st = parseTrade((m.status || {}).trade_date);
  const ix = ["NIFTY 50", "SENSEX", "NIFTY NEXT 50", "NIFTY BANK", "NIFTY FIN SERVICE", "NIFTY MIDCAP 100", "NIFTY SMLCAP 100", "INDIA VIX"].map((k) => I[k]).filter(Boolean);
  const n = I["NIFTY 50"];
  const fh = fromHigh(n);
  const ixHead = n && ok(n.pct) ? `Nifty ${n.pct >= 0 ? "rose" : "fell"} ${nf(Math.abs(n.pct))}%${fh ? ` and is ${fh.charAt(0).toLowerCase()}${fh.slice(1)}` : ""}` : "Indian indices";
  const secs = sortedSectors();
  const mx = Math.max(0.5, ...secs.map((s) => Math.abs(s.pct)));
  const fl = m.flows || [];
  const gl = m.global || [];
  const cm = m.commodities || [];
  const c = (k) => cm.find((q) => q.name === k);
  $("v-prices").innerHTML = `<div class="vhead"><h2 class="heading-4">Prices</h2>
      <p class="body-6 mute">Indian indices from NSE${st ? ` for the session of ${esc(dayTxt(st.iso))}${st.min != null ? `, ${ampm(st.min)}` : ""}` : ""}. World markets and commodities as last reported. The magenta dot marks the current level between the low and the high.</p></div>
    <section class="p-sec"><h3 class="heading-6">${esc(ixHead)}</h3><p class="caption-5 mute">Indian indices</p>
      ${table("Indian indices", `<th>Index</th><th>Last</th><th class="lo">Change</th><th>Day</th><th class="lo">Day range</th><th class="lo">52 week range</th><th class="lo">1 week</th><th>1 month</th><th class="lo">1 year</th><th class="lo">P/E</th>`,
        ix.map((q) => `<tr><td>${esc(q.name)}</td><td>${nf(q.price)}</td><td class="lo ${dir(q.change)}">${sign(q.change)}</td>${td(q.pct)}${rcell(q.low, q.high, q.price, "lo")}${rcell(q.year_low, q.year_high, q.price, "lo")}${td(q.week_pct, "lo")}${td(q.month_pct)}${td(q.year_pct, "lo")}<td class="lo">${q.pe ? nf(q.pe, 1) : "–"}</td></tr>`).join(""))}</section>
    <section class="p-sec"><h3 class="heading-6">${esc(sectorHead(secs))}</h3><p class="caption-5 mute">Sector indices, sorted by the day's move</p>
      ${table("Sector indices", `<th>Sector</th><th>Last</th><th>Day</th><th class="lo">1 week</th><th>1 month</th><th class="lo">1 year</th><th class="lo">52 week range</th><th class="lo">P/E</th>`,
        secs.map((s) => `<tr><td>${esc(s.name)}</td><td>${nf(s.price)}</td>${td(s.pct)}${td(s.week_pct, "lo")}${td(s.month_pct)}${td(s.year_pct, "lo")}${rcell(s.year_low, s.year_high, s.price, "lo")}<td class="lo">${s.pe ? nf(s.pe, 1) : "–"}</td></tr>`).join("") || `<tr><td colspan="8">No sector data right now.</td></tr>`)}
      ${secs.length ? `<div class="bars" style="margin-top:24px;max-width:560px">${secs.map((s) => `<span>${esc(s.name)}</span>${dbar(s.pct, mx)}<span class="num ${dir(s.pct)}">${pctTxt(s.pct)}</span>`).join("")}</div>` : ""}</section>
    <section class="p-sec"><h3 class="heading-6">${esc(flowHead(fl))}</h3><p class="caption-5 mute">Institutional money in the cash market${fl[0] && parseTrade(fl[0].date) ? `, ${esc(dayTxt(parseTrade(fl[0].date).iso))}` : ""}. Figures in ₹ crore.</p>
      ${fl.length ? table("Institutional flows", `<th>Who</th><th>Bought</th><th>Sold</th><th>Net</th>`, fl.map((f) => `<tr><td>${flowWho(f)}<span class="sm">${f.who === "DII" ? "DII" : "FII and FPI"}</span></td><td>${nf(f.buy, 0)}</td><td>${nf(f.sell, 0)}</td><td class="${dir(f.net)}">${sign(f.net, 0)}</td></tr>`).join("")) : `<p class="body-6 mute">No flow data right now.</p>`}</section>
    <section class="p-sec"><h3 class="heading-6">${gl.length ? `${gl.filter((q) => q.pct > 0).length} of ${gl.length} world indices rose` : "World markets"}</h3><p class="caption-5 mute">World markets, last close or live level</p>
      ${table("World markets", `<th>Index</th><th class="lo txt">Region</th><th>Last</th><th>Day</th><th class="lo">1 week</th><th>1 month</th>`, gl.map((q) => `<tr><td>${esc(q.name)}</td><td class="lo txt">${esc(q.region || "")}</td><td>${nf(q.price)}</td>${td(q.pct)}${td(q.week_pct, "lo")}${td(q.month_pct)}</tr>`).join(""))}</section>
    <section class="p-sec"><h3 class="heading-6">${esc([verb(c("Gold")), verb(c("Brent crude"))].filter(Boolean).join(", ") || "Commodities")}</h3><p class="caption-5 mute">Commodities and crypto. Gold and silver are international prices in US dollars per ounce.</p>
      ${table("Commodities", `<th>Name</th><th class="lo txt">Unit</th><th>Last</th><th class="lo">Change</th><th>Day</th>`, cm.filter((q) => q.name !== "USD/INR").map((q) => `<tr><td>${esc(q.name)}</td><td class="lo txt">${esc(q.unit || "")}</td><td>${nf(q.price)}</td><td class="lo ${dir(q.change)}">${sign(q.change)}</td>${td(q.pct)}</tr>`).join(""))}</section>`;
}

/* ---------------- news ---------------- */
const shortAgo = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 60) return `${Math.max(m, 1)}m`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h` : istFmt(iso, { weekday: "short" });
};
function currentStories() {
  let list;
  if (S.q) {
    const words = S.q.toLowerCase().split(/\s+/).filter(Boolean);
    const seen = new Set();
    list = [];
    for (const sec of D.sections) for (const s of sec.stories) {
      const t = `${s.title} ${s.summary} ${s.source}`.toLowerCase();
      if (!seen.has(s.id) && words.every((w) => t.includes(w))) { seen.add(s.id); list.push(s); }
    }
  } else {
    list = (D.sections.find((s) => s.id === S.sec) || { stories: [] }).stories.slice();
    if (S.country) list = list.filter((s) => (s.countries || []).includes(S.country));
  }
  return S.sort === "new" ? list.sort((a, b) => new Date(b.published) - new Date(a.published)) : list.sort((a, b) => b.score - a.score);
}
function renderFilters() {
  const sec = D.sections.find((s) => s.id === S.sec);
  if (S.q || !sec || !sec.stories.some((s) => (s.countries || []).length)) { $("filters").innerHTML = ""; return; }
  const count = {};
  sec.stories.forEach((s) => (s.countries || []).forEach((c) => (count[c] = (count[c] || 0) + 1)));
  const names = Object.keys(count).sort((a, b) => count[b] - count[a]);
  $("filters").innerHTML = [`<button type="button" class="f" data-c="" aria-pressed="${!S.country}">All countries</button>`]
    .concat(names.map((c) => `<button type="button" class="f" data-c="${esc(c)}" aria-pressed="${S.country === c}">${esc(c)} ${count[c]}</button>`)).join("");
}
const itemHTML = (s) => `<li class="story-i" data-id="${esc(s.id)}">
  <button type="button" class="s-btn"${wide.matches ? (s.id === S.sel ? ' aria-current="true"' : "") : ' aria-expanded="false"'}>
    <span class="s-time" title="${esc(istFmt(s.published, LONG))}">${esc(shortAgo(s.published))}</span>
    <span><span class="s-title">${esc(s.title)}</span>
      <span class="s-meta"><span>${esc(s.source)}</span>${s.sources.length > 1 ? `<span>${s.sources.length} sources</span>` : ""}${s.explainer ? `<span class="tag">Explained</span>` : ""}${s.top ? `<span class="tag">In the briefing</span>` : ""}</span>
      ${s.summary ? `<span class="s-sum">${esc(s.summary)}</span>` : ""}</span>
  </button></li>`;
function renderReader() {
  const s = S.sel && lookup[S.sel];
  $("reader").innerHTML = s ? exHTML(s, "reader") : `<p class="body-6 mute">Pick a story to read its explainer here.</p>`;
  $("reader").scrollTop = 0;
}
function renderNews() {
  const sec = D.sections.find((s) => s.id === S.sec);
  $("secTabs").innerHTML = D.sections.map((s) => `<button type="button" data-sec="${esc(s.id)}" aria-pressed="${!S.q && s.id === S.sec}">${esc(SHORT[s.id] || s.title)}</button>`).join("");
  const list = currentStories();
  $("newsTitle").textContent = S.q ? "Search results" : sec ? sec.title : "News";
  $("newsCount").textContent = S.q
    ? `${list.length} ${list.length === 1 ? "story matches" : "stories match"} “${S.q}” across all sections`
    : `${list.length} stories, updated ${istFmt(D.generated_at, { hour: "numeric", minute: "2-digit" })}`;
  renderFilters();
  if (wide.matches && (!S.sel || !list.some((s) => s.id === S.sel))) {
    const first = list.find((s) => s.explainer) || list[0];
    S.sel = first ? first.id : null;
  }
  const hot = !S.q ? (D.hot || []).filter((id) => lookup[id]).slice(0, 5) : [];
  const hotHTML = hot.length ? `<li class="hotlist"><h3 class="title-3">Most covered right now</h3><ol>${hot.map((id) => `<li><button type="button" class="hot-item" data-id="${esc(id)}"><b>${esc(lookup[id].source)}</b><span>${esc(lookup[id].title)}</span></button></li>`).join("")}</ol></li>` : "";
  $("list").innerHTML = hotHTML + (list.length ? list.map(itemHTML).join("")
    : S.q ? `<li class="empty"><h3 class="heading-6">No stories match “${esc(S.q)}”</h3><p class="body-6 mute">Try a company name or a shorter word.</p></li>`
    : `<li class="empty"><h3 class="heading-6">No stories here right now</h3><p class="body-6 mute">New headlines arrive every 30 minutes.</p></li>`);
  if (wide.matches) renderReader();
}
function exHTML(s, mode) {
  const e = s.explainer || (B && B.explainers && B.explainers[s.id]);
  let h = `<div class="ex"><p class="caption-5 mute">${esc(s.source)}, ${esc(istFmt(s.published, LONG))}</p>`;
  if (mode) h += `<h2 class="heading-5 ex-title"${mode === "sheet" ? ' id="sheetTitle"' : ""}>${esc(s.title)}</h2>`;
  if (e) {
    h += `<h3 class="title-3">What happened</h3>${(e.what || []).map((p) => `<p class="body-3">${esc(p)}</p>`).join("")}`;
    if (e.why) h += `<h3 class="title-3">Why it matters</h3><p class="body-3">${esc(e.why)}</p>`;
    if (e.impact) h += `<div class="impact"><h3 class="title-3">Market impact</h3><p class="body-3">${esc(e.impact)}</p></div>`;
    if (e.numbers && e.numbers.length) h += `<h3 class="title-3">Key numbers</h3><ul class="nums">${e.numbers.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    h += `<p class="caption-5 mute">AI explainer written from the ${esc(e.from || "article")}${e.via ? ` (${esc(e.via)})` : ""}.</p>`;
  } else {
    h += `<p class="body-3">${esc(s.summary || "")}</p><p class="caption-5 mute">No AI explainer for this story. Explainers are written for the most important stories in each briefing.</p>`;
  }
  const others = (s.sources || []).filter((o) => o.link !== s.link);
  if (others.length) h += `<p class="caption-5 mute">Also covered by ${others.map((o) => `<a href="${esc(o.link)}" target="_blank" rel="noopener noreferrer">${esc(o.source)}</a>`).join(", ")}</p>`;
  h += `<a class="read" href="${esc(s.link)}" target="_blank" rel="noopener noreferrer">Read the full article on ${esc(s.source)} <svg class="i" aria-hidden="true"><use href="#i-out"/></svg></a></div>`;
  return h;
}
function openSheet(id) {
  const s = story(id);
  if (!s) return;
  $("sheetBody").innerHTML = `<button type="button" class="x" aria-label="Close"><svg class="i" aria-hidden="true"><use href="#i-x"/></svg></button>${exHTML(s, "sheet")}`;
  const dlg = $("sheet");
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
}

/* ---------------- alerts (Telegram) ---------------- */
function repo() {
  const m = /^([\w-]+)\.github\.io$/i.exec(location.hostname);
  const name = location.pathname.split("/").filter(Boolean)[0];
  return m && name ? { owner: m[1], name } : null;
}
function renderAlerts() {
  const tg = (D && D.telegram) || { status: "off" };
  const r = repo();
  const secret = r ? `<a class="linkish" href="https://github.com/${esc(r.owner)}/${esc(r.name)}/settings/secrets/actions/new" target="_blank" rel="noopener noreferrer">the new secret page of your repository</a>` : "your repository's Settings, then Secrets and variables, then Actions";
  const bot = tg.bot ? `@${esc(tg.bot)}` : "your bot";
  const botLink = tg.bot ? `<a class="linkish" href="https://t.me/${esc(tg.bot)}" target="_blank" rel="noopener noreferrer">Open ${bot} in Telegram</a>` : "";
  let status;
  if (tg.status === "linked") status = `<p class="stat ok title-2"><i></i>Linked to ${bot}${tg.since ? ` since ${esc(istFmt(tg.since, { day: "numeric", month: "long" }))}` : ""}</p>
    <p class="body-3">Send <code>stop</code> to the bot to pause alerts, and <code>start</code> to resume.</p>`;
  else if (tg.status === "paused") status = `<p class="stat title-2"><i></i>Paused</p><p class="body-3">Send <code>start</code> to ${bot} to resume alerts and the morning digest.</p>${botLink}`;
  else if (tg.status === "waiting") status = `<p class="stat wait title-2"><i></i>Waiting for your message</p>
    ${tg.bot && tg.code ? `<p><a class="btn" href="https://t.me/${encodeURIComponent(tg.bot)}?start=${encodeURIComponent(tg.code)}" target="_blank" rel="noopener noreferrer"><svg class="i" aria-hidden="true"><use href="#i-tg"/></svg>Link in Telegram</a></p>
    <p class="body-6 mute">Opens ${bot}. Tap Start and the code is sent for you.</p>` : ""}
    <p class="body-3">Or send this code to ${bot} yourself:</p><p class="code">${esc(tg.code || "")}</p>
    <p class="body-6 mute">The code works for 24 hours, then a new one appears here. The site reads new messages at each update, every 15 to 30 minutes, then links your chat and replies to confirm.</p>`;
  else if (tg.status === "error") status = `<p class="stat title-2"><i></i>Telegram did not answer at the last update</p>
    <p class="body-3">${tg.message ? `It said: ${esc(tg.message)}. ` : ""}If you made a new bot or changed its token, update the <code>TELEGRAM_BOT_TOKEN</code> secret on ${secret}.</p>`;
  else status = `<p class="stat title-2"><i></i>Not set up yet</p><ol class="stepsN body-3">
    <li>In Telegram, open <b>@BotFather</b>, send <code>/newbot</code> and pick any name. It replies with a token, a long code with a colon in it.</li>
    <li>Go to ${secret}. Name the secret <code>TELEGRAM_BOT_TOKEN</code>, paste the token and save.</li>
    <li>Wait for the next update, up to 30 minutes. This page then shows a six digit code.</li>
    <li>Send that code to your new bot. It replies to confirm, and the alerts start.</li></ol>`;
  $("v-alerts").innerHTML = `<div class="vhead"><h2 class="heading-4">Telegram alerts</h2><p class="body-6 mute">A morning digest and a message when the market makes a big move, sent to your Telegram by your own bot.</p></div>
    <div class="al"><section>${status}</section>
      <section><h3 class="heading-6">What it sends</h3><ul class="pts">
        <li class="body-3"><b class="title-3">Morning digest</b> after 7 am: the briefing headline, GIFT Nifty, Wall Street, crude, gold, the rupee, yesterday's flows, today's big events and what to watch.</li>
        <li class="body-3"><b class="title-3">Nifty or Bank Nifty</b> moving 1.5%, 2.5% or 3.5% in a session.</li>
        <li class="body-3"><b class="title-3">India VIX</b> jumping 10% in a day, or crossing 20 or 25.</li>
        <li class="body-3"><b class="title-3">Gold</b> moving 2% or 3%, and <b class="title-3">Brent crude</b> moving 3% or 5%.</li>
        <li class="body-3"><b class="title-3">The rupee</b> hitting its weakest level of the year, or moving 0.5% against the dollar.</li>
        <li class="body-3"><b class="title-3">Foreign investors</b> buying or selling ₹5,000 crore or more in a day.</li></ul>
        <p class="body-6 mute">Each alert is sent once. Alerts between 10 pm and 7 am arrive silently.</p></section>
      <section><h3 class="heading-6">Opening links from Telegram</h3><p class="body-6 mute">Telegram opens links in its own browser, which keeps no saved password, so it asks again. Choose Open in Chrome or Open in Safari from its menu to stay unlocked, or add News Desk to your home screen.</p></section></div>`;
}

/* ---------------- navigation ---------------- */
const VIEWS = ["today", "calendar", "rupee", "prices", "news", "alerts"];
function renderView() {
  if (!D) return;
  ({ today: renderToday, calendar: renderCalendar, rupee: renderRupee, prices: renderPrices, news: renderNews, alerts: renderAlerts })[S.view]();
}
function show(scroll) {
  for (const v of VIEWS) $(`v-${v}`).hidden = S.view !== v;
  renderView();
  document.querySelectorAll(".nav a").forEach((a) => (a.dataset.v === S.view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  if (scroll) {
    const top = S.view === "today" ? 0 : Math.max(0, $("main").getBoundingClientRect().top + scrollY - (innerWidth >= 1024 ? 64 : 8));
    if (Math.abs(scrollY - top) > 4) scrollTo({ top, behavior: calm.matches ? "auto" : "smooth" });
  }
}
function route(scroll) {
  let [v, sub] = decodeURIComponent(location.hash.slice(1)).split("/");
  if (D.sections.some((s) => s.id === v)) { sub = v; v = "news"; }
  if (v === "brief" || !VIEWS.includes(v)) v = "today";
  S.view = v;
  if (v === "news" && sub && D.sections.some((s) => s.id === sub) && sub !== S.sec) { S.sec = sub; S.country = ""; S.sel = null; S.q = ""; $("q").value = ""; }
  show(scroll);
}

/* ---------------- private lock ----------------
   The data is AES-GCM encrypted with a key made from the password (PBKDF2, 600,000 rounds).
   This device keeps that key in IndexedDB as a non-extractable CryptoKey: scripts can use it to
   decrypt but cannot read it out, and the password itself is never stored. */
const OLD_PW = "newsdesk-pw";
const keys = {};
let PW = null;
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const kid = (o) => `${o.salt}|${o.iter}`;
async function derive(pw, o) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64(o.salt), iterations: o.iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}
async function decrypt(o, key) {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(o.iv) }, key, b64(o.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
async function unseal(o) {
  if (!o || o.locked !== 1) return o;
  const id = kid(o);
  if (!keys[id]) {
    if (!PW) throw new Error("locked");
    keys[id] = await derive(PW, o);
  }
  return decrypt(o, keys[id]);
}
function idb(mode, fn) {
  return new Promise((res, rej) => {
    if (!window.indexedDB) { rej(new Error("no IndexedDB")); return; }
    const rq = indexedDB.open("news-desk", 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore("keys");
    rq.onerror = () => rej(rq.error);
    rq.onsuccess = () => {
      const tx = rq.result.transaction("keys", mode);
      const r = fn(tx.objectStore("keys"));
      tx.oncomplete = () => { res(r && r.result); rq.result.close(); };
      tx.onerror = tx.onabort = () => { rej(tx.error); rq.result.close(); };
    };
  });
}
const getDeviceKey = () => idb("readonly", (s) => s.get("device")).catch(() => null);
const saveDeviceKey = (o) => idb("readwrite", (s) => s.put({ id: kid(o), key: keys[kid(o)] }, "device")).catch(() => null);
const forgetDeviceKey = () => idb("readwrite", (s) => s.delete("device")).catch(() => null);
function oldPassword() {
  try {
    const l = localStorage.getItem(OLD_PW), s = sessionStorage.getItem(OLD_PW);
    return l ? { pw: l.trim(), keep: true } : s ? { pw: s.trim(), keep: false } : null;
  } catch (e) { return null; }
}
function dropOldPassword() { try { localStorage.removeItem(OLD_PW); sessionStorage.removeItem(OLD_PW); } catch (e) { /* storage blocked */ } }
const pageParts = () => document.querySelectorAll("body > .skip, body > .top, body > .day, body > .nav, body > main, body > .foot");

let capsOn = false;
function showLock(raw) {
  const m = modeAt();
  $("lockMode").textContent = `${m.title}. ${m.sub}`;
  pageParts().forEach((el) => (el.inert = true));
  $("lock").hidden = false;
  setTimeout(() => $("pw").focus(), 30);
  const err = (msg) => { $("lockErr").textContent = msg; $("pw").setAttribute("aria-invalid", msg ? "true" : "false"); };
  $("lockForm").onsubmit = async (e) => {
    e.preventDefault();
    const typed = $("pw").value.trim();
    if (!typed) { err("Type your password first."); $("pw").focus(); return; }
    err("");
    $("unlock").disabled = true;
    $("unlock").textContent = "Unlocking…";
    // Try what was typed first, then the slips phone keyboards make: doubled spaces, Caps Lock,
    // a capital added or dropped at the start of a word. This only saves retyping. Anyone attacking
    // the encrypted files would not use this form, so it does not make guessing any easier.
    const single = typed.replace(/\s+/g, " ");
    const swap = (w) => w.replace(/[a-z]/gi, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
    const title = (w) => w.toLowerCase().replace(/(^|\s)([a-z])/g, (m, a, c) => a + c.toUpperCase());
    const tries = [...new Set([typed, single, ...(capsOn ? [swap(single)] : []), title(single), single.toLowerCase()])];
    let done = false;
    for (const p of tries) {
      try {
        const key = await derive(p, raw);
        D = await decrypt(raw, key);
        keys[kid(raw)] = key;
        PW = p;
        done = true;
        break;
      } catch (e2) { /* try the next one */ }
    }
    $("unlock").disabled = false;
    $("unlock").textContent = "Unlock";
    if (!done) {
      err("That password did not open the page. Capitals and the space both count. Tap the eye to see what you typed.");
      $("pw").select();
      return;
    }
    if ($("remember").checked) await saveDeviceKey(raw);
    dropOldPassword();
    $("pw").value = "";
    $("lock").hidden = true;
    pageParts().forEach((el) => (el.inert = false));
    boot();
  };
}
$("pwEye").addEventListener("click", () => {
  const show = $("pw").type === "password";
  $("pw").type = show ? "text" : "password";
  $("pwEye").setAttribute("aria-pressed", String(show));
  $("pwEye").setAttribute("aria-label", show ? "Hide password" : "Show password");
  $("pwEye").querySelector("use").setAttribute("href", show ? "#i-eye-off" : "#i-eye");
  $("pw").focus();
});
for (const ev of ["keydown", "keyup"]) {
  $("pw").addEventListener(ev, (e) => {
    if (!e.getModifierState) return;
    capsOn = e.getModifierState("CapsLock");
    $("caps").hidden = !capsOn;
  });
}
$("pw").addEventListener("input", () => { if ($("lockErr").textContent) { $("lockErr").textContent = ""; $("pw").setAttribute("aria-invalid", "false"); } });

/* ---------------- loading ---------------- */
async function fetchRaw(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function loadBrief(file) {
  briefFile = file || null;
  if (!file) { B = null; return; }
  try { B = await unseal(await fetchRaw(`data/briefings/${file}`)); }
  catch (e) { B = null; }
}
function indexStories() {
  for (const k of Object.keys(lookup)) delete lookup[k];
  for (const sec of D.sections) for (const s of sec.stories) lookup[s.id] = s;
}
function renderHeader() {
  $("stamp").innerHTML = `Updated ${esc(istFmt(D.generated_at, { hour: "numeric", minute: "2-digit" }))}<span class="stamp-x">, India time</span>`;
  const f = D.feeds || { ok: 0, total: 0, failed: [] };
  $("footStats").textContent = `${f.ok} of ${f.total} feeds answered at the last update${(f.failed || []).length ? ` (not responding: ${f.failed.join(", ")})` : ""}. ${D.politics_hidden || 0} politics stories hidden.`;
}

let booted = false;
async function boot() {
  indexStories();
  renderHeader();
  await loadBrief(D.latest_briefing);
  renderDay(true);
  route(false);
  if (!booted) {
    booted = true;
    setInterval(tick, 30 * 1000);
    setInterval(refresh, 10 * 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { tick(); refresh(); } });
  }
}
function tick() {
  if (!D) return;
  const changed = renderDay(false);
  if (changed && S.view === "today") renderToday();
}
let lastCheck = Date.now();
async function refresh() {
  if (Date.now() - lastCheck < 2 * 60 * 1000) return;
  lastCheck = Date.now();
  try {
    const nd = await unseal(await fetchRaw("data/latest.json"));
    if (!nd || nd.generated_at === D.generated_at) return;
    const onLatest = briefFile === D.latest_briefing;
    const newBrief = nd.latest_briefing !== D.latest_briefing;
    D = nd;
    indexStories();
    if (newBrief && onLatest) await loadBrief(D.latest_briefing);
    renderHeader();
    renderDay(false);
    if (!(S.view === "news" && document.querySelector(".exp"))) renderView();
  } catch (e) { /* try again at the next check */ }
}

async function start() {
  renderDay(false);
  let raw;
  try {
    raw = await fetchRaw("data/latest.json");
  } catch (e) {
    $("v-today").innerHTML = `<div class="empty"><h2 class="heading-6">Couldn't load the news</h2><p class="body-6 mute">Check your connection, then refresh the page.</p></div>`;
    return;
  }
  if (raw.locked !== 1) { D = raw; boot(); return; }
  $("lockBtn").hidden = false;
  const rec = await getDeviceKey();
  if (rec && rec.key && rec.id === kid(raw)) keys[rec.id] = rec.key;
  const old = oldPassword();
  if (!keys[kid(raw)] && old) PW = old.pw;
  try { D = await unseal(raw); } catch (e) { D = null; }
  if (D && old && !rec && old.keep) await saveDeviceKey(raw);
  dropOldPassword();
  if (D) { boot(); return; }
  if (rec) await forgetDeviceKey();
  delete keys[kid(raw)];
  PW = null;
  showLock(raw);
}

/* ---------------- events ---------------- */
document.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip, .hot-item");
  if (chip) { openSheet(chip.dataset.id); return; }
  if (e.target.closest(".x")) { $("sheet").close(); return; }
  const cb = e.target.closest("[data-cal]");
  if (cb) { S.cal = cb.dataset.cal; renderCalendar(); document.querySelector(`[data-cal="${S.cal}"]`).focus(); return; }
  const sb = e.target.closest("[data-sec]");
  if (sb) {
    S.sec = sb.dataset.sec; S.country = ""; S.sel = null; S.q = ""; $("q").value = "";
    history.replaceState(null, "", `#news/${S.sec}`);
    renderNews();
    document.querySelector(`[data-sec="${S.sec}"]`).focus();
    return;
  }
  if (e.target.closest("#toLatest")) loadBrief(D.latest_briefing).then(renderToday);
});
document.addEventListener("change", (e) => {
  if (e.target.id === "smeBox") { S.sme = e.target.checked; renderCalendar(); $("smeBox").focus(); }
  if (e.target.id === "arch") loadBrief(e.target.value).then(() => { renderToday(); $("arch").focus(); });
});
$("filters").addEventListener("click", (e) => {
  const f = e.target.closest(".f");
  if (!f) return;
  S.country = f.dataset.c; S.sel = null; renderNews();
});
$("list").addEventListener("click", (e) => {
  const btn = e.target.closest(".s-btn");
  if (!btn) return;
  const li = btn.closest(".story-i");
  const id = li.dataset.id;
  if (wide.matches) {
    S.sel = id;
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
wide.addEventListener("change", () => { if (D && S.view === "news") renderNews(); });
$("sheet").addEventListener("click", (e) => { if (e.target === $("sheet")) $("sheet").close(); });
let qt;
$("q").addEventListener("input", (e) => {
  clearTimeout(qt);
  qt = setTimeout(() => { S.q = e.target.value.trim(); S.sel = null; renderNews(); }, 150);
});
for (const [id, v] of [["sTop", "top"], ["sNew", "new"]]) {
  $(id).addEventListener("click", () => {
    S.sort = v;
    $("sTop").setAttribute("aria-pressed", String(v === "top")); $("sNew").setAttribute("aria-pressed", String(v === "new"));
    renderNews();
  });
}
$("lockBtn").addEventListener("click", async () => { await forgetDeviceKey(); dropOldPassword(); location.reload(); });
window.addEventListener("hashchange", () => { if (D) route(true); });

start();
}
