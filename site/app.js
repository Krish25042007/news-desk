{
"use strict";
/* News Desk. One scrolling page in the reader's order: Today, News (yesterday), Calendar, Rupee, Prices,
   Reports. Alerts opens on its own. Today holds only what was published since midnight India time; News holds
   yesterday, then the full briefing; Reports holds one report for every week and one for every month.
   Nothing is shown twice.
   House rules: .claude/skills/news-desk-design/SKILL.md */

/* ---------------- helpers ---------------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ok = (v) => v != null && v !== "" && !isNaN(v);
const nf = (v, d = 2) => !ok(v) ? "–" : Number(v).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
const sign = (v, d = 2) => !ok(v) ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + nf(Math.abs(v), d);
const pctTxt = (v) => !ok(v) ? "–" : `${sign(v)}%`;
const dir = (v) => !ok(v) ? "flat" : v > 0 ? "up" : v < 0 ? "down" : "flat";
// A change as shown in figures: a drawn triangle for the direction (the sign is in the text), N/A when missing.
const pctH = (v) => !ok(v) ? `<span aria-hidden="true">N/A</span><span class="vh">Not available</span>`
  : `${v > 0 ? '<i class="ar u" aria-hidden="true"></i>' : v < 0 ? '<i class="ar d" aria-hidden="true"></i>' : ""}${pctTxt(v)}`;
const TZ = "Asia/Kolkata";
const istFmt = (d, o) => new Date(d).toLocaleString("en-IN", { timeZone: TZ, ...o });
const LONG = { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" };
const MODEL_NAMES = { "gemini-4-hydrogen": "Gemini 4 Hydrogen", "gemini-3.8-flash": "Gemini 3.8 Flash", "gemini-flash-latest": "Gemini Flash", "gemini-3.5-flash-lite": "Gemini 3.5 Flash Lite", "gemini-4-carbon": "Gemini 4 Carbon" };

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
const noon = (iso) => new Date(`${iso}T12:00:00+05:30`);
const addDays = (iso, n) => { const d = noon(iso); d.setUTCDate(d.getUTCDate() + n); return istNow(d).iso; };
const weekday = (iso) => noon(iso).getUTCDay();
const dayTxt = (iso, o = { weekday: "short", day: "numeric", month: "short" }) => istFmt(noon(iso), o).replace(",", "");
const ampm = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : null; };
const clock = (d) => ampm(istNow(new Date(d)).min);
const istDay = (d) => istNow(new Date(d)).iso;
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

/* ---------------- data ---------------- */
let D = null;            // latest.json
let B = null;            // the briefing shown in full under News
let briefFile = null;    // its file name
const BR = {};           // briefing file -> briefing (or null when it could not be opened)
const lookup = {};
const SECTIONS = ["today", "news", "calendar", "rupee", "prices", "reports"];
const S = { sec: "today", cal: "all", sme: false, open: new Set(), day: null };
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const M = () => (D && D.markets) || {};
const idx = (k) => (M().indices || {})[k];
const glob = (n) => (M().global || []).find((x) => x.name === n);
const com = (n) => (M().commodities || []).find((x) => x.name === n);
const fxr = (c) => ((D && D.fx) || []).find((r) => r.code === c);
const usd = () => fxr("USD") || (com("USD/INR") && { ...com("USD/INR"), code: "USD", name: "US dollar", unit: 1 });
const cal = () => (D && D.calendar) || [];
const story = (id) => lookup[id] || (B && B.stories && B.stories[id] && { id, ...B.stories[id] })
  || (R && R.stories && R.stories[id] && { id, ...R.stories[id] });
const isSme = (e) => e.kind === "ipo" && /\bSME\b/.test(e.title);
const lastSession = (m = M()) => { const t = parseTrade((m.status || {}).trade_date); return t ? t.iso : null; };
// An older briefing from the picker is shown with the figures saved alongside it, never today's.
const onOld = () => !!(B && D && D.latest_briefing && briefFile !== D.latest_briefing);
const BM = () => {
  if (!onOld()) return M();
  const s = B.market_snapshot || {};
  return { indices: s.indices || null, flows: s.flows || null, status: s.status || null, sectors: s.sectors || null, saved: true };
};

/* ---------------- reading habit ----------------
   Kept in this browser only (localStorage), never sent anywhere. The reader asked on 2026-12-12 for
   reasons to come back and keep reading: a streak, a daily goal, read marks and what is new since the
   last visit. The page works the same when storage is blocked. */
const store = {
  get(k, d) { try { const v = localStorage.getItem(`nd-${k}`); return v == null ? d : (JSON.parse(v) ?? d); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(`nd-${k}`, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
};
const GOAL = 5;
const H = (() => {
  const h = store.get("habit", {}), obj = (o) => o && typeof o === "object" && !Array.isArray(o);
  return { days: Array.isArray(h.days) ? h.days.filter((d) => typeof d === "string") : [], read: obj(h.read) ? h.read : {}, quiz: obj(h.quiz) ? h.quiz : {}, best: Number(h.best) || 0,
    reps: Array.isArray(h.reps) ? h.reps.filter((d) => typeof d === "string").slice(-40) : [] };
})();
const saveH = () => store.set("habit", H);
const SEEN = (() => { const v = store.get("seen", null); return typeof v === "number" && v < Date.now() ? v : null; })();
const markSeen = () => store.set("seen", Date.now());
if (SEEN == null) markSeen();
function streak() {
  const set = new Set(H.days);
  let n = 0, d = istNow().iso;
  while (set.has(d) && n < 400) { n++; d = addDays(d, -1); }
  return n;
}
function recordVisit() {
  const t = istNow().iso;
  if (!H.days.includes(t)) { H.days.push(t); H.days = H.days.slice(-120); }
  const cutoff = addDays(t, -21);
  for (const [id, d] of Object.entries(H.read)) if (typeof d !== "string" || d < cutoff) delete H.read[id];
  H.best = Math.max(H.best, streak());
  saveH();
}
const readToday = () => { const t = istNow().iso; return Object.values(H.read).filter((d) => d === t).length; };
const isNew = (s) => SEEN != null && !H.read[s.id] && new Date(s.published).getTime() > SEEN;
const RING = 50.27; // 2 pi r for r = 8
let ringWas = 0;
function renderHabit() {
  const el = $("habit");
  if (!el || !D) return;
  const st = streak(), r = readToday(), f = Math.min(1, r / GOAL);
  const days = st >= 2 ? `Day ${st} of your reading streak.` : "Day 1 of your reading streak.";
  const goal = r >= GOAL ? `${r} stories read today, goal reached.` : `${r} of ${GOAL} stories read today.`;
  el.innerHTML = `<svg class="ring${f >= 1 ? " full" : ""}" viewBox="0 0 20 20" aria-hidden="true"><circle class="t" cx="10" cy="10" r="8"/><circle class="v" cx="10" cy="10" r="8" style="stroke-dashoffset:${(RING * (1 - ringWas)).toFixed(2)}"/></svg><span>${days} ${goal}</span>`;
  el.hidden = false;
  const v = el.querySelector(".v"), to = (RING * (1 - f)).toFixed(2);
  if (ringWas !== f && !calm.matches) requestAnimationFrame(() => requestAnimationFrame(() => { v.style.strokeDashoffset = to; }));
  else v.style.strokeDashoffset = to;
  ringWas = f;
}
function markRead(id) {
  const t = istNow().iso;
  if (!id || H.read[id] === t) return;
  const before = readToday();
  H.read[id] = t;
  saveH();
  document.querySelectorAll("[data-story]").forEach((el) => { if (el.dataset.story === id) el.classList.add("seen"); });
  renderHabit();
  if (before < GOAL && readToday() >= GOAL) {
    $("edStatus").textContent = `You read ${GOAL} stories today. Daily goal reached.`;
    const ring = document.querySelector("#habit .ring");
    if (ring) ring.classList.add("pop");
  }
}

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
let lastMode = null;
function renderDay() {
  const t = istNow(), mode = modeAt(t);
  $("mode").textContent = mode.title;
  let sub = mode.sub;
  const st = parseTrade((M().status || {}).trade_date);
  if (mode.key === "open" && st && st.iso === t.iso && st.min != null) sub += ` Prices as of ${ampm(st.min)}.`;
  $("modeSub").textContent = sub;
  $("day").dataset.mode = mode.key;
  const changed = lastMode && lastMode !== mode.key;
  lastMode = mode.key;
  return changed;
}

/* ---------------- shared pieces ---------------- */
const spot = (lo, hi, v) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100)).toFixed(1);
const hasRange = (lo, hi, v) => ok(lo) && ok(hi) && ok(v) && hi > lo;
function rng(label, lo, hi, v, note, d = 2, name = "") {
  if (!hasRange(lo, hi, v)) return "";
  const said = (name || label || "Range") + (note ? `, ${note}` : "");
  return `<div class="rng" role="img" aria-label="${esc(said)}: low ${nf(lo, d)}, high ${nf(hi, d)}, now ${nf(v, d)}">
    ${label ? `<div class="rng-top"><b class="title-4">${esc(label)}</b><span>${esc(note || "")}</span></div>` : ""}
    <div class="rng-bar"><i style="left:${spot(lo, hi, v)}%"></i></div>
    <div class="rng-ends"><span>${nf(lo, d)}</span><span>${nf(hi, d)}</span></div></div>`;
}
function fromHigh(q) {
  if (!q || !ok(q.year_high) || !ok(q.price) || q.year_high <= 0) return "";
  const d = ((q.year_high - q.price) / q.year_high) * 100;
  return d < 0.5 ? "At its 52 week high" : `${nf(d, 1)}% below its 52 week high`;
}
// Sector bars as a list: each row reads as the name, then the signed move. The bar itself is drawn only.
const sectorBars = (secs, mx) => `<ul class="bars" role="list" aria-label="Sector moves, biggest rise first">${secs.map((s) => `<li><span>${esc(s.name)}</span>${dbar(s.pct, mx)}<span class="num ${dir(s.pct)}">${pctH(s.pct)}</span></li>`).join("")}</ul>`;
const dbar = (v, mx) => `<div class="dbar" aria-hidden="true"><span class="${v >= 0 ? "p" : "n"}" style="width:calc(${((Math.abs(v || 0) / mx) * 50).toFixed(1)}% - 1px)"></span></div>`;
const flowWho = (f) => f.who === "DII" ? "Domestic funds" : "Foreign investors";
function chips(ids) {
  const list = (ids || []).map((id) => [id, story(id)]).filter((x) => x[1]);
  if (!list.length) return "";
  const total = {}, seen = {};
  list.forEach(([, s]) => (total[s.source] = (total[s.source] || 0) + 1));
  return `<span class="src"><span class="vh">Sources: </span>${list.map(([id, s], i) => {
    seen[s.source] = (seen[s.source] || 0) + 1;
    const label = total[s.source] > 1 ? `${s.source} ${seen[s.source]}` : s.source;
    return `<span class="nw"><button type="button" class="chip" data-id="${esc(id)}" aria-label="${esc(label)}: ${esc(s.title)}">${esc(label)}</button>${i < list.length - 1 ? "," : ""}</span>`;
  }).join(" ")}</span>`;
}
const pts = (list, none = "Nothing notable in the sources.") => list && list.length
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
const sortedSectors = (m = M()) => (m.sectors || []).filter((s) => ok(s.pct)).sort((a, b) => b.pct - a.pct);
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
// Every section of the page starts the same way: a rule, the name, the date it covers and one line on what is in it.
const secHead = (id, title, date, note) => `<header class="sec-h"><div class="sec-t"><h2 class="heading-3" id="h-${id}" tabindex="-1">${esc(title)}</h2>${date ? `<p class="title-2 mute">${esc(date)}</p>` : ""}</div>${note ? `<p class="body-6 mute">${note}</p>` : ""}</header>`;

/* ---------------- stories by day ----------------
   A story belongs to the India calendar day it was published on. Today is midnight to 23:59 on the
   current date; the News section is the day before. Each story appears once, under its first topic. */
function dayStories(day) {
  const used = new Set(), out = [];
  for (const sec of D.sections) {
    const list = [];
    for (const s of sec.stories) if (!used.has(s.id) && istDay(s.published) === day) { used.add(s.id); list.push(s); }
    list.sort((a, b) => b.score - a.score);
    if (list.length) out.push({ sec, list });
  }
  return out;
}
const headItem = (st, i, fresh) => `<li${fresh ? ` class="fresh" style="--i:${i}"` : ""}><button type="button" class="head${H.read[st.id] ? " seen" : ""}" data-open="${esc(st.id)}" data-story="${esc(st.id)}">
  <span class="h-t">${esc(st.title)}</span><span class="h-m caption-5">${esc(st.source)}, ${clock(st.published)}${(st.sources || []).length > 1 ? `, ${st.sources.length} sources` : ""}${st.explainer ? ", explained" : ""}${isNew(st) ? '<span class="nu">, new</span>' : ""}<span class="rd">, read</span></span></button></li>`;
function topicBlock(sec, list, day, unit, freshFrom = -1) {
  const id = `${day}:${sec.id}`, open = S.open.has(id), shown = open ? list : list.slice(0, 3), tid = `t-${day}-${sec.id}`;
  return `<section class="topic" data-topic="${esc(id)}" aria-labelledby="${tid}"><div class="topic-h"><h3 class="title-1" id="${tid}">${esc(sec.title)}</h3><span class="cnt caption-5">${list.length} ${unit}</span>
    ${list.length > 3 ? `<button type="button" class="linkish body-5 more" data-more="${esc(id)}" aria-expanded="${open}">${open ? "Show fewer" : `Show all ${list.length}`}<span class="vh"> ${esc(sec.title)} stories</span></button>` : ""}</div>
    <ul class="heads">${shown.map((s, i) => headItem(s, i - freshFrom, freshFrom >= 0 && i >= freshFrom)).join("")}</ul></section>`;
}

/* ---------------- 1. today ---------------- */
function numCell(label, q, { money = "", d = 2, rupee = false } = {}) {
  if (!q || !ok(q.price)) return `<div class="nc"><dt class="caption-4">${esc(label)}</dt><dd class="v">–</dd><dd class="c flat"><span aria-hidden="true">N/A</span><span class="vh">Not available</span></dd></div>`;
  const cls = rupee ? dir(-(q.pct || 0)) : dir(q.pct);
  return `<div class="nc"><dt class="caption-4">${esc(label)}</dt><dd class="v" data-n="${Number(q.price)}" data-d="${d}" data-pre="${money}" data-k="${esc(label)}">${money}${nf(q.price, d)}</dd><dd class="c ${cls}">${pctH(q.pct)}</dd></div>`;
}
function numbersRow() {
  const big = (q) => (q && q.price >= 1000 ? 0 : 2);
  return `<dl class="nums" aria-label="Key prices">${[
    numCell("Nifty 50", idx("NIFTY 50")), numCell("Sensex", idx("SENSEX")), numCell("Bank Nifty", idx("NIFTY BANK")),
    numCell("India VIX", idx("INDIA VIX")), numCell("GIFT Nifty", glob("GIFT Nifty")),
    numCell("Gold", com("Gold"), { money: "$", d: big(com("Gold")) }), numCell("Brent crude", com("Brent crude"), { money: "$" }),
    numCell("USD/INR", usd(), { money: "₹", rupee: true })].join("")}</dl>`;
}
const todaysBriefs = () => { const t = istNow().iso, list = (D.briefings || []).filter((b) => b.date === t); return { am: list.find((b) => b.mode === "morning"), pm: list.find((b) => b.mode === "evening") }; };
const firstSentences = (s, n = 2) => { const p = String(s || "").split(/(?<=[.!?])\s+(?=[A-Z0-9])/); return p.slice(0, n).join(" "); };
// The short brief on Today. The long analysis is written once, in the News section.
function briefCard(mode, entry) {
  const b = entry && BR[entry.file], x = b && b.brief, label = mode === "morning" ? "Morning brief" : "Evening brief";
  if (x) {
    const watch = (x.watch || []).slice(0, 3);
    return `<article class="brief on" aria-labelledby="bh-${mode}"><p class="kick"><span class="title-4">${label}</span><span class="caption-5 mute">Written ${clock(b.generated_at)}</span></p>
      <h3 class="heading-5" id="bh-${mode}">${esc(x.headline)}</h3><p class="body-3 mute">${esc(firstSentences(x.summary))}</p>
      ${watch.length ? `<div><p class="title-4 sub">What to watch</p><ul class="pts">${watch.map((p) => `<li class="body-6">${esc(p.text)}</li>`).join("")}</ul></div>` : ""}
      <p><button type="button" class="linkish body-5" data-brief="${esc(entry.file)}">Full analysis in News</button></p></article>`;
  }
  const t = istNow(), due = mode === "morning" ? 420 : 960, at = mode === "morning" ? "7 am" : "4 pm";
  const head = mode === "morning" ? "What to know before the bell" : "How today went, in a few lines";
  const note = t.min < due
    ? (mode === "morning" ? "Overnight markets, the cues for the open and what to watch, in a few lines." : "The session after the 3:30 pm close: the move, the sectors that led and what it means for tomorrow.")
    : `It normally arrives a little after ${at}. The page picks it up by itself.`;
  return `<article class="brief" aria-labelledby="bh-${mode}"><p class="kick"><span class="title-4 mute">${label}</span><span class="caption-5 mute">${t.min < due ? `Arrives after ${at}` : "Not here yet"}</span></p>
    <h3 class="heading-5 mute" id="bh-${mode}">${head}</h3><p class="body-6 mute">${note}</p></article>`;
}
function renderToday() {
  const t = istNow(), groups = dayStories(t.iso), all = groups.flatMap((g) => g.list);
  const newest = all.reduce((m, s) => Math.max(m, new Date(s.published).getTime()), 0), fresh = all.filter(isNew).length;
  const since = SEEN == null ? "" : istDay(SEEN) === t.iso ? clock(SEEN) : istFmt(SEEN, LONG);
  const { am, pm } = todaysBriefs(), evs = cal().filter((e) => e.date === t.iso);
  $("v-today").innerHTML = secHead("today", "Today", dayTxt(t.iso, { weekday: "long", day: "numeric", month: "long" }),
      all.length ? `Only what was published today, from midnight India time. ${all.length} ${all.length === 1 ? "story" : "stories"} so far, the newest at ${clock(newest)}.` : "Only what is published today, from midnight India time. The first stories arrive with the next update.")
    + numbersRow()
    + `<div class="briefs">${briefCard("morning", am)}${briefCard("evening", pm)}</div>`
    + repNudge()
    + (evs.length ? `<section class="caltoday" aria-labelledby="ctTitle"><h3 class="title-1" id="ctTitle">On the calendar today</h3>${evList(evs, false, true)}</section>` : "")
    + `<section class="topics" aria-labelledby="topicsTitle"><div class="topics-h"><h3 class="heading-5" id="topicsTitle">Today’s news by topic</h3>
      ${fresh ? `<p class="body-6"><span class="nu">${fresh} new ${fresh === 1 ? "story" : "stories"}</span> since your last visit, ${esc(since)}.</p>` : `<p class="body-6 mute">Select a headline to read its explainer.</p>`}</div>
      ${groups.length ? `<div class="tgrid">${groups.map((g) => topicBlock(g.sec, g.list, t.iso, "today")).join("")}</div>` : `<div class="empty"><p class="body-6 mute">Nothing published since midnight yet. Yesterday’s news is in the next section.</p></div>`}</section>`;
}

/* ---------------- 2. news: yesterday, then the full briefing ---------------- */
const slug = (t, pre = "p") => `${pre}-` + t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// Long sections (Companies, World) can be hidden; the choice holds while the page is open.
const folded = new Set();
const foldBtn = (id, title) => `<button type="button" class="btn-line fold" data-fold="${id}">${folded.has(id) ? "Show" : "Hide"}<span class="vh"> ${esc(title.toLowerCase())}</span></button>`;
const part = (title, sub, body, fold = false, pre = "p") => {
  const id = slug(title, pre);
  const head = `<h4 class="title-1" id="${id}-h" tabindex="-1">${esc(title)}</h4>${sub ? `<p class="caption-5 mute">${esc(sub)}</p>` : ""}`;
  return `<section class="part" id="${id}" data-toc="${esc(title)}"><div class="part-side${fold ? " has-fold" : ""}">${fold ? `<div>${head}</div>${foldBtn(id, title)}` : head}</div><div class="part-body" id="${id}-b"${fold && folded.has(id) ? " hidden" : ""}>${body}</div></section>`;
};
const block = (title, body) => `<div><h5 class="title-3 sub-h">${esc(title)}</h5>${body}</div>`;
function lastSessionPart(x, k) {
  const m = BM();
  if (m.saved) k = "after";
  const n = (m.indices || {})["NIFTY 50"];
  const prose = x && x.market ? `<div class="prose"><h5 class="title-2">${esc(x.market.title || "The market")}</h5>${(x.market.paragraphs || []).map((p) => `<p class="body-3">${esc(p)}</p>`).join("")}</div>` : "";
  let figs = "";
  if (n) {
    let breadth = "";
    if (ok(n.advances) && ok(n.declines)) breadth = `<div class="rng" role="img" aria-label="${n.advances} Nifty stocks rose and ${n.declines} fell">
      <div class="rng-top"><b class="title-4">${n.advances} of ${n.advances + n.declines} Nifty stocks rose</b><span>${n.declines} fell</span></div>
      <div class="split"><span class="a" style="flex:${n.advances}"></span><span class="b" style="flex:${n.declines}"></span></div></div>`;
    figs = `<div class="stack">${rng("Nifty day range", n.low, n.high, n.price, `${nf(n.price)} ${k === "open" ? "now" : "close"}`)}${rng("Nifty 52 week range", n.year_low, n.year_high, n.price, fromHigh(n))}${breadth}</div>`;
  }
  const secs = sortedSectors(m);
  const mx = Math.max(0.5, ...secs.map((s) => Math.abs(s.pct)));
  const bars = secs.length ? `<div><h5 class="title-3 sub-h">${esc(sectorHead(secs))}</h5>${sectorBars(secs, mx)}</div>`
    : `<p class="body-6 mute">${m.saved ? "Sector moves were not saved with this briefing. The latest briefing has them." : "Sector data is not available right now."}</p>`;
  const ls = lastSession(m);
  return part(k === "open" ? "This session" : "Last session", ls ? `${dayTxt(ls, { weekday: "long", day: "numeric", month: "short" })}, NSE` : "NSE", prose + `<div class="cols">${figs}${bars}</div>`);
}
const fullChains = (list) => (list || []).filter((c) => (c.cause || "").trim() && (c.effect || "").trim());
const chainBody = (list) => fullChains(list).map((c) => {
  const india = (c.india_impact || "").trim();
  return `<div class="chain"><div class="steps${india ? "" : " two"}">
    <div class="step"><b>Cause</b><p class="body-3">${esc(c.cause)}</p></div>
    <div class="step"><b>Effect</b><p class="body-3">${esc(c.effect)}</p></div>
    ${india ? `<div class="step india"><b>For India</b><p class="body-3">${esc(india)}</p></div>` : ""}</div>${chips(c.ids)}</div>`;
}).join("");
function chainsPart(x) {
  if (!x || !fullChains(x.chains).length) return "";
  return part("Cause and effect", "How events can reach Indian markets", chainBody(x.chains));
}
function flowsPart(x) {
  const m = BM();
  const fl = m.flows || [];
  const mx = Math.max(1, ...fl.map((f) => Math.abs(f.net || 0)));
  const flows = fl.length ? `<div class="flows">${fl.map((f) => `<div><div class="flow-top"><span class="title-4">${flowWho(f)}</span><span class="num ${dir(f.net)}">${f.net >= 0 ? "+" : "−"}₹${nf(Math.abs(f.net), 0)} cr</span></div>
      ${dbar(f.net, mx)}<p class="caption-5 mute">Bought ₹${nf(f.buy, 0)} cr, sold ₹${nf(f.sell, 0)} cr</p></div>`).join("")}</div>`
    : `<p class="body-6 mute">${m.saved ? "Fund flows were not saved with this briefing." : "Flow data is not available right now."}</p>`;
  const v = (m.indices || {})["INDIA VIX"];
  const vix = v && ok(v.price) ? rng(`India VIX at ${nf(v.price)}`, v.year_low, v.year_high, v.price, "52 week range") || `<p class="body-6">India VIX is at ${nf(v.price)} (${pctTxt(v.pct)}).</p>` : "";
  const d = fl[0] && parseTrade(fl[0].date);
  return part("Sentiment and flows", d ? `Cash market, ${dayTxt(d.iso)}` : "", (x ? block("What's driving markets", pts(x.drivers)) : "")
    + `<div class="cols"><div class="stack"><h5 class="title-3">${esc(flowHead(fl))}</h5>${flows}</div><div class="stack">${vix}<p class="caption-5 mute">India VIX measures how much movement traders expect in the Nifty over the next 30 days. Below 13 is calm, above 20 is nervous.</p></div></div>`);
}
// The briefing keeps the AI's words and the session figures. Calendar lists, the rupee table and the
// world price table are left out, because the Calendar, Rupee and Prices sections already show them.
const watchPart = (x) => (x.watch || []).length ? part("What to watch", "", pts(x.watch)) : "";
const companiesPart = (x) => (x.corporate || []).length ? part("Companies", "", pts(x.corporate), true) : "";
const policyPart = (x) => (x.policy || []).length ? part("Government, RBI and SEBI", "", pts(x.policy)) : "";
function worldPart(x) {
  const regions = (x.world || []).length ? `<div class="cols">${x.world.map((w) => block(w.region, pts(w.points))).join("")}</div>` : "";
  const commod = (x.commodities || []).length ? block("Bullion, oil and metals", pts(x.commodities)) : "";
  return regions || commod ? part("World and bullion", "", regions + commod, true) : "";
}
// Words the AI wrote for this briefing, for a reading time at 220 words a minute.
function briefWords(o) {
  if (typeof o === "string") return o.split(/\s+/).filter(Boolean).length;
  if (Array.isArray(o)) return o.reduce((n, v) => n + briefWords(v), 0);
  if (o && typeof o === "object") return Object.entries(o).reduce((n, [k, v]) => n + (k === "ids" ? 0 : briefWords(v)), 0);
  return 0;
}
function byline(b) {
  const n = Object.keys(b.stories || {}).length;
  const mins = Math.max(1, Math.ceil(briefWords(b.brief) / 220));
  return `${b.mode === "morning" ? "Morning briefing, before the market opens" : "Evening briefing, after the close"}. Written ${istFmt(b.generated_at, LONG)} by ${MODEL_NAMES[b.model] || b.model}${n ? ` from ${n} linked stories` : ""}. About ${mins} ${mins === 1 ? "minute" : "minutes"} to read.`;
}
// Term of the day: one market term a day from the glossary, with a button to learn another.
let todOff = 0;
function todBody() {
  const day = Math.floor(noon(istNow().iso).getTime() / 864e5);
  const [, , text, name] = GLOSS[(day + todOff) % GLOSS.length];
  return `<p class="title-3">${esc(name)}</p><p class="body-3 mute">${esc(text)}</p><p><button type="button" class="linkish body-5" id="todNext">Learn another term</button></p>`;
}
function fullBriefing() {
  const x = B && B.brief, list = D.briefings || [];
  const pick = list.length ? `<label class="sel"><span class="vh">Choose a briefing</span><select id="arch">${list.map((b) => `<option value="${esc(b.file)}"${b.file === briefFile ? " selected" : ""}>${esc(dayTxt(b.date))}, ${b.mode === "morning" ? "morning" : "evening"}</option>`).join("")}</select><svg class="i" aria-hidden="true"><use href="#i-caret"/></svg></label>` : "";
  let h = `<section class="fullb" aria-labelledby="fullBriefTitle"><header class="brief-head" id="fullBrief" tabindex="-1"><div class="brief-meta"><h3 class="heading-4" id="fullBriefTitle">The full briefing</h3>${pick}</div>
    <p class="caption-5 mute">${x ? esc(byline(B)) : "The morning briefing arrives after 7 am and the evening one after 4 pm."}</p></header>`;
  if (onOld()) h += `<div class="old"><p class="body-6">You are reading an older briefing, from ${esc(istFmt(B.generated_at, LONG))}.</p><button type="button" class="btn-line" id="toLatest">Back to the latest</button></div>`;
  if (!x) return h + `<div class="empty"><p class="body-6 mute">${briefFile ? "This briefing could not be opened. Pick another one from the list." : "No briefing yet."}</p></div></section>`;
  const { am, pm } = todaysBriefs(), onToday = [am, pm].some((e) => e && e.file === briefFile);
  let p = lastSessionPart(x, modeAt().key) + (onToday ? "" : watchPart(x)) + chainsPart(x) + flowsPart(x) + companiesPart(x) + policyPart(x) + worldPart(x);
  if ((x.followups || []).length) p += part("Following up", "From the last briefing", pts(x.followups));
  p += quizPart(x) + part("Term of the day", "One market term a day, in plain words", todBody());
  return h + `<div class="brief-grid"><nav class="toc" aria-label="Sections of the briefing"><ul id="tocList"></ul></nav><div class="brief-parts">${p}</div></div></section>`;
}
function renderNews() {
  const y = addDays(istNow().iso, -1), groups = dayStories(y), n = groups.reduce((a, g) => a + g.list.length, 0);
  $("v-news").innerHTML = secHead("news", "News", `Yesterday, ${dayTxt(y, { weekday: "long", day: "numeric", month: "long" })}`,
      `Yesterday’s major events in each topic, then the full analysis from the briefing.${n ? ` ${n} stories.` : ""}`)
    + (groups.length ? `<div class="tgrid">${groups.map((g) => topicBlock(g.sec, g.list, y, "yesterday")).join("")}</div>` : `<div class="empty"><p class="body-6 mute">No stories from yesterday are left in the feeds. They come back with the next update.</p></div>`)
    + fullBriefing();
  wireToc();
}

/* ---------------- test yourself: recall the cause and effect chains ---------------- */
const hash = (str) => { let h = 2166136261; for (let k = 0; k < str.length; k++) h = Math.imul(h ^ str.charCodeAt(k), 16777619); return h >>> 0; };
function shuffle(arr, seed) {   // the same order every time, so a saved answer keeps pointing at the same option
  const a = arr.slice();
  let x = seed || 1;
  for (let k = a.length - 1; k > 0; k--) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; const j = x % (k + 1); [a[k], a[j]] = [a[j], a[k]]; }
  return a;
}
function quizQs(x) {
  const cs = ((x && x.chains) || []).filter((c) => (c.cause || "").trim() && (c.india_impact || "").trim());
  if (cs.length < 2) return [];
  return cs.slice(0, 6).map((c, i) => {
    const others = cs.filter((_, j) => j !== i).map((o) => o.india_impact.trim());
    const right = c.india_impact.trim();
    const wrong = [others[i % others.length], others[(i + 1) % others.length]].filter((v, k, a) => v && v !== right && a.indexOf(v) === k);
    const opts = shuffle([right, ...wrong], hash(`${i}|${c.cause}`));
    return { c, opts, ok: opts.indexOf(right) };
  });
}
const quizKey = () => briefFile || (B && B.generated_at) || "briefing";
const quizScore = (qs, ans) => {
  const done = qs.filter((_, i) => ans[i] != null).length, right = qs.filter((q, i) => ans[i] === q.ok).length;
  return done === 0 ? `${qs.length} questions` : done < qs.length ? `${done} of ${qs.length} answered, ${right} right` : `${right} of ${qs.length} right`;
};
function quizItem(q, i, n, a, just) {
  const done = a != null;
  return `<li class="qz${done ? " done" : ""}" data-q="${i}"><p class="caption-5 mute">Question ${i + 1} of ${n}</p>
    <p class="title-3">${esc(q.c.cause)}</p><p class="body-6 mute">What could this mean for India?</p>
    <div class="qz-opts" role="group" aria-label="Answers to question ${i + 1}">${q.opts.map((o, k) => `<button type="button" class="qz-o${done && k === q.ok ? " right" : done && k === a ? " wrong" : ""}${just && k === a ? " just" : ""}" data-o="${k}"${done ? " disabled" : ""}>${esc(o)}</button>`).join("")}</div>
    <div class="qz-res" tabindex="-1">${done ? `<p class="body-5 ${a === q.ok ? "up" : "down"}">${a === q.ok ? "Right." : "Not quite. The answer from the briefing is marked in green."}</p><p class="body-6">How it travels: ${esc(q.c.effect)}</p>${chips(q.c.ids)}` : ""}</div></li>`;
}
function quizPart(x) {
  const qs = quizQs(x);
  if (!qs.length) return "";
  const ans = H.quiz[quizKey()] || {};
  return part("Test yourself", "Answer from memory, then see how each event travels", `<p class="title-4 qz-score" id="qzScore">${quizScore(qs, ans)}</p>
    <ol class="qz-list">${qs.map((q, i) => quizItem(q, i, qs.length, ans[i])).join("")}</ol>`);
}
function answer(btn) {
  const li = btn.closest(".qz"), qs = quizQs(B && B.brief);
  const i = Number(li.dataset.q), k = Number(btn.dataset.o), q = qs[i];
  if (!q) return;
  const key = quizKey(), ans = (H.quiz[key] = H.quiz[key] || {});
  if (ans[i] != null) return;
  ans[i] = k;
  const keys = Object.keys(H.quiz);
  if (keys.length > 12) delete H.quiz[keys[0]];
  saveH();
  const tpl = document.createElement("template");
  tpl.innerHTML = quizItem(q, i, qs.length, k, true).trim();
  const fresh = tpl.content.firstElementChild;
  li.replaceWith(fresh);
  fresh.querySelector(".qz-res").focus({ preventScroll: true });
  $("qzScore").textContent = quizScore(qs, ans);
}

/* ---------------- motion that follows the data ----------------
   Prices roll into place once per page load and again when an update changes them, with a short
   green or red flash. Bars and range dots move in when they first come into view. All of it is off
   when the device asks for reduced motion. */
const prevPx = {};
function rollNumbers(root) {
  root.querySelectorAll("[data-n]").forEach((el) => {
    const to = Number(el.dataset.n), k = el.dataset.k, d = Number(el.dataset.d), pre = el.dataset.pre || "";
    const from = prevPx[k];
    prevPx[k] = to;
    if (calm.matches || !ok(to) || from === to) return;
    if (from != null) el.classList.add(to > from ? "fl-up" : "fl-down");
    const start = from == null ? to * 0.994 : from, t0 = performance.now(), dur = 900;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 4);
      el.textContent = pre + nf(start + (to - start) * e, d);
      if (p < 1) requestAnimationFrame(step);
    };
    el.textContent = pre + nf(start, d);
    requestAnimationFrame(step);
    setTimeout(() => { el.textContent = pre + nf(to, d); }, dur + 150);   // frames can pause in a background tab
  });
}
let growObs = null;
function growIn(root) {
  if (calm.matches || !("IntersectionObserver" in window)) return;
  if (!growObs) growObs = new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); growObs.unobserve(en.target); } }), { rootMargin: "0px 0px -8% 0px" });
  root.querySelectorAll(".bars, .flows, .rng, .rchart, .tl").forEach((el) => { el.classList.add("grow"); growObs.observe(el); });
}

// Plain meanings for market terms, attached to the first place each appears on the page.
const GLOSS = [
  ["bps", /\b(bps|basis points?)\b/i, "Basis points. One basis point is 0.01 percentage point, so 25 bps is 0.25%.", "Basis points"],
  ["fii", /\b(FIIs?|FPIs?)\b/, "Foreign institutional investors: overseas funds that buy and sell Indian shares. Also called FPIs.", "FII and FPI"],
  ["dii", /\bDIIs?\b/, "Domestic institutional investors: Indian mutual funds, insurers, banks and pension funds.", "DII"],
  ["w52", /\b52[\s-]?(week|wk)s?\b/i, "52 week range: the lowest and highest price over the past year.", "52 week range"],
  ["repo", /\brepo rate\b/i, "The rate at which the RBI lends to banks. A cut makes loans cheaper. A rise makes borrowing dearer to fight inflation.", "Repo rate"],
  ["cpi", /\b(CPI|retail inflation)\b/, "Consumer price inflation: how fast prices rise compared with a year ago. The RBI aims to keep it near 4%, within 2% to 6%.", "CPI inflation"],
  ["gdp", /\bGDP\b/, "Gross domestic product: the value of everything an economy produces. Quarterly GDP growth shows how fast India is expanding.", "GDP"],
  ["pe", /\bP\/E\b/, "Price to earnings: the share price divided by a year of profit per share. A higher P/E means investors pay more for each rupee of profit.", "P/E ratio"],
  ["gift", /\bGIFT Nifty\b/, "Nifty futures traded at GIFT City in Gujarat for longer hours than NSE. Before 9:15 am it hints at how the Nifty may open.", "GIFT Nifty"],
  ["ipo", /\bIPOs?\b/, "Initial public offering: a company selling shares to the public for the first time and listing on an exchange.", "IPO"],
  ["sip", /\bSIPs?\b/, "Systematic investment plan: a fixed sum put into a mutual fund every month. SIP money keeps domestic funds buying.", "SIP"],
  ["yield", /\b(bond|Treasury|gilt) yields?\b/i, "The yearly return on a government bond at today's price. Rising yields make borrowing dearer and shares less attractive by comparison.", "Bond yield"],
  ["fiscal", /\bfiscal deficit\b/i, "How much more the government spends than it earns in a year, shown as a share of GDP. The gap is filled by borrowing.", "Fiscal deficit"],
  ["brent", /\bBrent\b/, "The global benchmark price for crude oil. India imports most of its oil, so a rise weakens the rupee and pushes up inflation.", "Brent crude"],
  ["vix", /\bIndia VIX\b/, "A fear gauge worked out from Nifty option prices: how much movement traders expect over the next 30 days. Below 13 is calm, above 20 is nervous.", "India VIX"],
];
function glossary(root) {
  if (!root) return;
  const skip = "button, a, h1, h2, h3, h4, h5, th, select, summary, nav, .gl, .vh, .scroll, .nums, .qz, .heads, .topic, [role=img], [aria-hidden=true]";
  for (const [key, re, text] of GLOSS) {
    if (document.getElementById(`tip-${key}`)) continue;   // one tip per term on the page, at its first appearance
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const m = re.exec(n.nodeValue);
      if (!m) continue;
      const word = n.splitText(m.index);
      word.splitText(m[0].length);
      const gl = document.createElement("span");
      gl.className = "gl";
      gl.innerHTML = `<button type="button" class="term" aria-describedby="tip-${key}">${esc(m[0])}</button><span class="tip" id="tip-${key}" role="tooltip">${esc(text)}</span>`;
      word.replaceWith(gl);
      break;
    }
  }
}
// Keep each tip inside the screen, so it never causes sideways scrolling. The position comes from the
// term's own box and the text size zoom on main, so it does not matter whether the tip is showing.
function placeTip(gl) {
  const tip = gl && gl.querySelector(".tip");
  const box = gl && gl.getClientRects()[0];
  if (!tip || !box) return;
  const z = parseFloat(getComputedStyle($("main")).zoom) || 1; // CSS pixels to screen pixels
  const vw = document.documentElement.clientWidth;
  const w = Math.min(280, (vw - 32) / z);
  const over = box.left + w * z - (vw - 16);
  tip.style.maxWidth = `${w}px`;
  tip.style.left = over > 0 ? `${-Math.min(over, box.left - 16) / z}px` : "0px";
}
const placeTips = () => document.querySelectorAll(".gl").forEach(placeTip);
let tipFrame = 0;
addEventListener("resize", () => { cancelAnimationFrame(tipFrame); tipFrame = requestAnimationFrame(placeTips); });
if (document.fonts) document.fonts.ready.then(placeTips);

// Contents for the full briefing: a sticky list on wide screens, a row of buttons on phones.
const tocObs = {};
function wireToc(root = $("v-news"), list = $("tocList"), key = "news") {
  if (tocObs[key]) tocObs[key].disconnect();
  if (!list || !root) return;
  const secs = [...root.querySelectorAll(".part")];
  list.innerHTML = secs.map((s) => `<li><button type="button" data-jump="${esc(s.id)}">${esc(s.dataset.toc)}</button></li>`).join("");
  const seen = new Map();
  tocObs[key] = new IntersectionObserver((ents) => {
    ents.forEach((en) => seen.set(en.target.id, en.isIntersecting));
    const cur = secs.find((s) => seen.get(s.id));
    list.querySelectorAll("button").forEach((b) => {
      if (cur && b.dataset.jump === cur.id) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
  }, { rootMargin: "-96px 0px -55% 0px" });
  secs.forEach((s) => tocObs[key].observe(s));
}

/* ---------------- 6. reports (last on the page, after Prices, as the reader asked on 2026-12-13): one for every week and one for every month ----------------
   A weekly report covers Saturday to Friday and is written on Saturday after 10 am India time; a monthly
   report covers the calendar month and is written on the 1st. Every figure comes from NSE, the ECB, the
   page's own record of closes or Yahoo Finance futures closes; the AI writes the words and cites the stories (scripts/reports.py). */
let R = null;              // the report shown
let repId = null;          // its id, e.g. week-2026-12-11 or month-2026-12
let repMonth = null;       // the month whose reports are in the tabs (YYYY-MM)
const RP = {};             // report file -> report, or null when it could not be opened
const drawn = new Set();   // reports whose chart has already drawn itself in on this visit
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const reps = () => (D && Array.isArray(D.reports) ? D.reports : []).filter((r) => r && r.id && r.file && r.to);
const newestRep = () => reps().slice().sort((a, b) => b.to.localeCompare(a.to) || (a.kind === "month") - (b.kind === "month"))[0] || null;
const monthName = (ym) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const dShort = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1].slice(0, 3)}`;
const spanShort = (a, b) => (a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8, 10)} to ${dShort(b)}` : `${dShort(a)} to ${dShort(b)}`);
const per = (r) => (r && r.kind === "month" ? "month" : "week");
const opened = (id) => H.reps.includes(id);
// The next reports to come, shown as tabs that cannot be chosen yet.
function pendingReps(t = istNow()) {
  const have = new Set(reps().map((r) => r.id)), out = [];
  const when = (iso) => (iso === t.iso ? (t.min < 600 ? "Arrives today after 10 am" : "Arrives later today") : `Arrives ${dayTxt(iso)}`);
  const week = (fri) => ({ kind: "week", id: `week-${fri}`, from: addDays(fri, -6), to: fri, label: `Week ${Math.floor((+fri.slice(8, 10) - 1) / 7) + 1} of ${MONTHS[+fri.slice(5, 7) - 1]}` });
  const wd = weekday(t.iso), lastFri = addDays(t.iso, -((((wd - 5) % 7) + 7) % 7 || 7));
  if (wd === 6 && !have.has(`week-${lastFri}`)) out.push({ ...week(lastFri), due: when(t.iso) });
  else out.push({ ...week(addDays(lastFri, 7)), due: when(addDays(lastFri, 8)) });
  const ym = t.iso.slice(0, 7), first = `${ym}-01`;
  let y = +ym.slice(0, 4), m = +ym.slice(5, 7) + 1;
  if (m > 12) { m = 1; y++; }
  const next = `${y}-${String(m).padStart(2, "0")}-01`, prevYm = addDays(first, -1).slice(0, 7);
  if (t.iso === first && !have.has(`month-${prevYm}`)) out.push({ kind: "month", id: `month-${prevYm}`, from: `${prevYm}-01`, to: addDays(first, -1), label: monthName(prevYm), due: when(t.iso) });
  if (!have.has(`month-${ym}`)) out.push({ kind: "month", id: `month-${ym}`, from: first, to: addDays(next, -1), label: monthName(ym), due: when(next) });
  return out;
}
async function getRep(file) {
  if (!file) return null;
  if (RP[file] === undefined) { try { RP[file] = await unseal(await fetchRaw(`data/reports/${file}`)); } catch (e) { RP[file] = null; } }
  return RP[file];
}
// The report to show: the one picked, else the newest. stick moves a reader who was on the newest to a newer one.
async function loadReport(stick = false) {
  const list = reps(), nw = newestRep();
  if (!repId || stick || !list.some((r) => r.id === repId)) repId = nw ? nw.id : null;
  const e = list.find((r) => r.id === repId);
  if (e) repMonth = e.to.slice(0, 7);
  R = e ? await getRep(e.file) : null;
}

function repPicker() {
  const ready = reps(), pend = pendingReps();
  const months = [...new Set(ready.map((r) => r.to.slice(0, 7)))].sort().reverse();
  if (!months.includes(repMonth)) repMonth = months[0];
  const list = [...ready.map((r) => ({ ...r, ready: true })), ...pend.filter((p) => p.to.slice(0, 7) === repMonth)]
    .filter((r) => r.to.slice(0, 7) === repMonth)
    .sort((a, b) => (a.kind === "month") - (b.kind === "month") || a.to.localeCompare(b.to));
  const tabs = list.map((r) => {
    const name = r.kind === "month" ? MONTHS[+r.to.slice(5, 7) - 1] : r.label.replace(/ of .*$/, "");
    const sub = !r.ready ? r.due : r.kind === "month" ? "Whole month" : spanShort(r.from, r.to);
    const sel = !!r.ready && r.id === repId;
    return `<button type="button" role="tab" class="rtab" id="rt-${esc(r.id)}" aria-selected="${sel}" tabindex="${sel ? 0 : -1}"${r.ready ? ` data-rep="${esc(r.id)}" aria-controls="repPanel"` : ' aria-disabled="true"'}>
      <span class="title-3">${esc(name)}</span><span class="caption-5">${esc(sub)}${r.ready && !opened(r.id) ? '<span class="nu">, new</span>' : ""}</span></button>`;
  }).join("");
  const mlist = months.length > 1
    ? `<div class="rmonths" role="group" aria-label="Month">${months.map((m) => `<button type="button" data-rmonth="${esc(m)}" aria-pressed="${m === repMonth}">${esc(monthName(m))}</button>`).join("")}</div>`
    : `<p class="title-4 mute">${esc(monthName(repMonth))}</p>`;
  return `<div class="rpick">${mlist}<div class="rtabs" role="tablist" aria-label="Reports of ${esc(monthName(repMonth))}">${tabs}<span class="rind" aria-hidden="true"></span></div></div>`;
}
// The magenta line under the chosen tab slides to the next one.
function placeInd(slide) {
  const bar = document.querySelector(".rind"), tab = document.querySelector('.rtab[aria-selected="true"]');
  if (!bar) return;
  if (!tab) { bar.style.opacity = "0"; return; }
  bar.classList.toggle("slide", !!slide && !calm.matches);
  bar.style.opacity = "1";
  bar.style.transform = `translateX(${tab.offsetLeft}px) scaleX(${tab.offsetWidth / 100})`;
}
const repLoading = () => `<div class="rskel" aria-busy="true"><p class="vh">Opening the report.</p><div class="skel s1"></div><div class="skel s2"></div><div class="skel s2 short"></div><div class="skel s3"></div></div>`;
const repError = (id) => `<div class="empty"><h3 class="heading-6">This report did not open</h3><p class="body-6 mute">The connection may have dropped while it loaded. Try again, or pick another report.</p>
  <p class="rretry"><button type="button" class="btn-line" data-rretry="${esc(id)}">Try again</button></p></div>`;
function repEmpty() {
  const p = pendingReps().find((x) => x.kind === "week");
  const when = p ? p.due.replace(/^Arrives /, "") : "on Saturday";
  return `<div class="empty"><h3 class="heading-6">No reports yet</h3><p class="body-6 mute">The first weekly report arrives ${esc(when)}${/after|later/.test(when) ? "" : " after 10 am"}. It covers Saturday to Friday: how the market moved each day, the sectors, the money flows and the stories behind them. A monthly report follows on the 1st of every month.</p></div>`;
}
function repPanelHTML() {
  const e = reps().find((r) => r.id === repId);
  if (!e) return "";
  if (RP[e.file] === undefined) return repLoading();
  if (!RP[e.file]) return repError(e.id);
  return repBody(RP[e.file]);
}
function renderReports() {
  const v = $("v-reports"), list = reps();
  const head = secHead("reports", "Reports", R ? `${R.label}, ${R.span}` : "Every week and every month",
    "One report for every week, Saturday to Friday, and one for every month. Read what happened on the days you missed.");
  if (!list.length) { v.innerHTML = head + repEmpty(); return; }
  v.innerHTML = head + repPicker() + `<div class="rpanel" id="repPanel" role="tabpanel" aria-labelledby="rt-${esc(repId)}">${repPanelHTML()}</div>`;
  placeInd(false);
  afterPanel(false);
}
async function selectRep(id, focusTab, focusPanel) {
  const e = reps().find((r) => r.id === id);
  if (!e) return;
  repId = id;
  if (e.to.slice(0, 7) !== repMonth || !document.querySelector(`.rtab[data-rep="${CSS.escape(id)}"]`)) {
    await loadReport();
    renderReports();
    const t = $(`rt-${id}`);
    if (t && focusTab) t.focus();
    return;
  }
  document.querySelectorAll(".rtab[data-rep]").forEach((b) => { const on = b.dataset.rep === id; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
  placeInd(true);
  if (focusTab) $(`rt-${id}`).focus();
  const panel = $("repPanel");
  panel.setAttribute("aria-labelledby", `rt-${id}`);
  if (RP[e.file] === undefined) panel.innerHTML = repLoading();
  R = await getRep(e.file);
  if (repId !== id) return;   // another tab was chosen while this one loaded
  const date = document.querySelector("#v-reports .sec-t p");
  if (date && R) date.textContent = `${R.label}, ${R.span}`;
  panel.innerHTML = repPanelHTML();
  afterPanel(true);
  if (focusPanel) { const f = $("repHead") || panel.querySelector("[data-rretry]"); if (f) f.focus({ preventScroll: true }); }
  $("edStatus").textContent = R ? `Showing the ${R.kind === "month" ? "monthly" : "weekly"} report for ${R.label}.` : "";
}
let repSeen = null;
function afterPanel(swap) {
  const panel = $("repPanel");
  if (!panel) return;
  if (swap && !calm.matches) { panel.classList.remove("swap"); void panel.offsetWidth; panel.classList.add("swap"); }
  wireToc(panel, $("repToc"), "rep");
  if (!drawn.has(repId)) { growIn(panel); countIn(panel); }
  drawChart();
  wireChart();
  glossary($("v-reports"));
  placeTips();
  // a report counts as opened once its headline has been on screen; its ", new" mark then goes
  if (repSeen) repSeen.disconnect();
  const head = $("repHead");
  if (head && "IntersectionObserver" in window) {
    const id = repId;
    repSeen = new IntersectionObserver((ents) => {
      if (!ents.some((en) => en.isIntersecting)) return;
      repSeen.disconnect();
      drawn.add(id);
      if (!opened(id)) { H.reps.push(id); H.reps = H.reps.slice(-40); saveH(); }
      const tab = $(`rt-${id}`), nu = tab && tab.querySelector(".nu");
      if (nu) nu.remove();
    });
    repSeen.observe(head);
  }
}

function repByline(r) {
  const n = Object.keys(r.stories || {}).length, mins = Math.max(1, Math.ceil(briefWords(r.report) / 220));
  const what = r.kind === "month" ? `Monthly report for ${monthName(r.from.slice(0, 7))}` : `Weekly report, Saturday ${dShort(r.from)} to Friday ${dShort(r.to)}`;
  return `${what}. Written ${istFmt(r.generated_at, LONG)} by ${MODEL_NAMES[r.model] || r.model}${n ? ` from ${n} linked stories` : ""}. About ${mins} ${mins === 1 ? "minute" : "minutes"} to read.`;
}
function repBody(r) {
  const x = r.report || {}, p = per(r);
  CH = chartData(r);
  let parts = glancePart(r) + daysPart(r) + moneyPart(r);
  if ((x.story || []).length) parts += part(`How the ${p} unfolded`, "", `<div class="prose">${x.story.map((t) => `<p class="body-3">${esc(t)}</p>`).join("")}</div>`, false, "r");
  if (fullChains(x.chains).length) parts += part("Cause and effect", `How the ${p}’s events reached Indian markets`, chainBody(x.chains), false, "r");
  if ((x.themes || []).length) parts += part(`Themes of the ${p}`, `Ideas that ran through more than one day`, `<div class="themes">${x.themes.map((t) => `<div class="theme"><h5 class="title-2">${esc(t.title || "")}</h5><p class="body-3">${esc(t.text)}</p>${chips(t.ids)}</div>`).join("")}</div>`, false, "r");
  if ((x.policy || []).length) parts += part("Government, RBI and SEBI", "", pts(x.policy), false, "r");
  if ((x.corporate || []).length) parts += part("Companies", "", pts(x.corporate), false, "r");
  if ((x.world || []).length || (x.commodities || []).length) {
    parts += part("World and commodities", "", `<div class="cols">${(x.world || []).length ? block("World", pts(x.world)) : ""}${(x.commodities || []).length ? block("Gold, oil and metals", pts(x.commodities)) : ""}</div>`, false, "r");
  }
  if ((x.next || []).length) parts += part(p === "week" ? "Next week" : "Next month", "Scheduled events and levels named in the briefings. No price predictions.", pts(x.next), false, "r");
  return `<header class="rhead" id="repHead" tabindex="-1"><h3 class="heading-4">${esc(x.headline || r.label)}</h3>${x.summary ? `<p class="body-3 dek">${esc(x.summary)}</p>` : ""}<p class="caption-5 mute">${esc(repByline(r))}</p></header>
    <div class="brief-grid"><nav class="toc" aria-label="Sections of the report"><ul id="repToc"></ul></nav><div class="brief-parts">${parts}</div></div>`;
}
function glancePart(r) {
  const f = r.figures || {}, ix = (f.indices || []).filter((q) => q && q.name), p = per(r);
  const n = ix.find((q) => q.name === "Nifty 50"), path = (f.nifty_path || []).filter((q) => ok(q.close));
  const sub = path.length ? `NSE closes, ${dayTxt(path[0].date)} to ${dayTxt(path[path.length - 1].date)}` : "NSE closes";
  const big = n && ok(n.pct) ? `<div class="rbig"><p class="title-3">Nifty 50</p>
      <p class="rbig-v heading-2 ${dir(n.pct)}">${n.pct ? `<i class="ar ${n.pct > 0 ? "u" : "d"}" aria-hidden="true"></i>` : ""}<span class="vh">${pctTxt(n.pct)}</span><span aria-hidden="true" data-count="${n.pct}">${pctTxt(n.pct)}</span></p>
      ${ok(n.from) && ok(n.to) ? `<p class="num body-6">${nf(n.from)} to ${nf(n.to)}</p>` : ""}
      <p class="caption-5 mute">${ok(n.low) && ok(n.high) ? `Range over the ${p}: ${nf(n.low)} to ${nf(n.high)}.` : ""}${n.sessions ? ` ${n.sessions} ${n.sessions === 1 ? "session" : "sessions"}.` : ""}</p></div>` : "";
  const chart = CH ? `<figure class="rchart" id="rChart"><figcaption class="caption-5 mute"><i class="rc-key" aria-hidden="true"></i>Dashed line: last ${p}’s close, ${nf(CH.base)}</figcaption>
      <div class="rc-plot" id="rcPlot" tabindex="0" role="group" aria-label="Chart of the Nifty 50 close each ${p === "week" ? "day" : "session"}. Use the left and right arrow keys to read each day." aria-describedby="rcRead"><svg aria-hidden="true" focusable="false"></svg><div class="rc-tip" id="rcTip" aria-hidden="true" hidden></div></div>
      <p class="caption-5 mute" id="rcRead" aria-live="polite">Point at the chart, or tap it, to read each day.</p></figure>` : "";
  const rest = ix.filter((q) => q.name !== "Nifty 50");
  const unit = p === "week" ? "Week" : "Month";
  const table = rest.length ? `<div class="scroll" tabindex="0" role="region" aria-label="Other indices over the ${p}"><table class="tbl rix"><thead><tr><th scope="col">Index</th><th scope="col">Close</th><th scope="col">${unit}</th><th scope="col" class="lo">Low to high over the ${p}</th></tr></thead>
      <tbody>${rest.map((q) => `<tr><th scope="row">${esc(q.name)}</th><td>${ok(q.to) ? nf(q.to) : "–"}</td><td class="${dir(q.pct)}">${pctH(q.pct)}</td><td class="lo rcell">${rng("", q.low, q.high, q.to, "", 2, `${q.name} over the ${p}`) || "–"}</td></tr>`).join("")}</tbody></table></div>` : "";
  const other = [...new Set(ix.filter((q) => q.source && q.source !== "NSE").map((q) => `${q.name}: ${q.source}`))];
  const note = `<p class="caption-5 mute">Closes from NSE${other.length ? `, except ${other.map(esc).join("; ")}` : ""}. A ${p} runs from the last close before it to the last close in it.</p>`;
  if (!big && !chart && !table) return part("At a glance", sub, `<p class="body-6 mute">NSE did not answer when this report was written, so it has no index figures.</p>`, false, "r");
  return part("At a glance", sub, `<div class="rglance">${big}${chart}</div>${table}${note}`, false, "r");
}
function daysPart(r) {
  const tl = ((r.report || {}).timeline || []).filter((t) => t && t.text), wk = r.kind !== "month";
  if (!tl.length) return "";
  const at = (d) => (CH ? CH.pts.findIndex((q) => q.date === d) : -1), mo = new RegExp(` of ${MONTHS[+r.to.slice(5, 7) - 1]}\\b`);
  const items = tl.map((t, i) => {
    const iso = wk && /^\d{4}-\d\d-\d\d$/.test(t.date || "") ? t.date : null, pt = iso ? at(iso) : -1;
    return `<li class="tl-i"${pt > 0 ? ` data-pt="${pt}"` : ""} style="--i:${i}"><div class="tl-when"><p class="title-4">${esc(iso ? dayTxt(iso) : String(t.when || "").replace(mo, ""))}</p>
      ${ok(t.nifty_pct) ? `<p class="caption-5 num ${dir(t.nifty_pct)}">${pctH(t.nifty_pct)}<span class="vh"> Nifty 50</span></p>` : ""}</div>
      <i class="tl-dot ${ok(t.nifty_pct) ? dir(t.nifty_pct) : ""}" aria-hidden="true"></i><div class="tl-body"><p class="body-3">${esc(t.text)}</p>${chips(t.ids)}</div></li>`;
  }).join("");
  return part(wk ? "Day by day" : "Week by week", wk ? "What moved the market each session, with the Nifty 50 move from NSE" : "What defined each week of the month", `<ol class="tl${wk ? "" : " mo"}">${items}</ol>`, false, "r");
}
const repFlowHead = (fl) => fl.map((x, i) => `${i ? x.name.charAt(0).toLowerCase() + x.name.slice(1) : x.name} ${x.net >= 0 ? "bought" : "sold"}`).join(", ");
function moneyPart(r) {
  const f = r.figures || {}, p = per(r), n = (f.indices || []).find((q) => q.name === "Nifty 50"), sessions = (n && n.sessions) || 0;
  const secs = (f.sectors || []).filter((s) => ok(s.pct)).sort((a, b) => b.pct - a.pct);
  const mx = Math.max(0.5, ...secs.map((s) => Math.abs(s.pct)));
  const bars = secs.length ? `<div><h5 class="title-3 sub-h">${esc(sectorHead(secs))}</h5>${sectorBars(secs, mx)}</div>` : `<p class="body-6 mute">NSE did not give sector figures for this ${p}.</p>`;
  const fl = (f.flows || []).filter((x) => ok(x.net)), fmx = Math.max(1, ...fl.map((x) => Math.abs(x.net)));
  const flows = `<div class="stack"><h5 class="title-3">${fl.length ? esc(repFlowHead(fl)) : "Money flows"}</h5>${fl.length ? `<div class="flows">${fl.map((x) => `<div><div class="flow-top"><span class="title-4">${esc(x.name)}</span><span class="num ${dir(x.net)}">${x.net >= 0 ? "+" : "−"}₹${nf(Math.abs(x.net), 0)} cr</span></div>${dbar(x.net, fmx)}
      <p class="caption-5 mute">${sessions && x.days < sessions ? `Net over ${x.days} of the ${sessions} sessions in the cash market. The page has no record of the rest.` : `Net over ${x.days} ${x.days === 1 ? "session" : "sessions"} in the cash market.`}</p></div>`).join("")}</div>` : `<p class="body-6 mute">The page had no fund flow figures for this ${p}.</p>`}</div>`;
  const px = (f.prices || []).filter((q) => q && ok(q.to));
  const row = (q) => {
    const usd = q.name === "USD/INR", cur = usd ? "₹" : "$";
    const said = usd && ok(q.pct) && q.pct ? `The dollar got ${nf(Math.abs(q.pct))}% ${q.pct < 0 ? "cheaper, so the rupee gained" : "dearer, so the rupee lost ground"}. ` : "";
    return `<div class="rpx"><div class="flow-top"><span class="title-4">${esc(q.name)}${q.unit && !usd ? ` <span class="caption-5 mute">${esc(q.unit)}</span>` : ""}</span><span class="num ${usd ? rupeeCls(q.pct) : dir(q.pct)}">${pctH(q.pct)}</span></div>
      <p class="num body-6">${ok(q.from) ? `${cur}${nf(q.from)} to ` : ""}${cur}${nf(q.to)}</p><p class="caption-5 mute">${esc(said)}${esc(q.source || "")}</p></div>`;
  };
  const missing = ["Gold", "Brent crude"].filter((nm) => !px.some((q) => q.name === nm));
  const prices = `<div class="stack"><h5 class="title-3">Rupee and commodities</h5>${px.map(row).join("")}
    ${missing.length ? `<p class="caption-5 mute">${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} not in this report, because the page had not kept a close from before the ${p} began. Later reports include ${missing.length > 1 ? "them" : "it"}.</p>` : ""}</div>`;
  return part("Sectors and money", `Sector indices from NSE, fund flows and the rupee over the ${p}`, `<div class="cols">${bars}<div class="stack">${flows}${prices}</div></div>`, false, "r");
}

/* The Nifty 50 line for the report: drawn in on first view, with a crosshair and a tooltip on pointer,
   touch and the arrow keys. A single series, so the title names it and there is no legend box. */
let CH = null, chActive = -1;
function chartData(r) {
  const f = r.figures || {}, n = (f.indices || []).find((q) => q.name === "Nifty 50");
  const path = (f.nifty_path || []).filter((q) => q && ok(q.close) && q.date);
  if (!n || !ok(n.from) || path.length < 2) return null;
  return { per: per(r), base: n.from, pts: [{ start: true, close: n.from, date: null, pct: null }, ...path.map((q) => ({ date: q.date, close: q.close, pct: q.pct }))] };
}
function niceStep(span, n) {
  const raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
function drawChart() {
  const box = $("rcPlot");
  if (!box || !CH) return;
  const W = Math.max(240, Math.round(box.clientWidth)), narrow = W < 480, H = narrow ? 200 : 240;
  const L = 52, Rp = 16, T = 16, Bm = 28, n = CH.pts.length;
  const vals = CH.pts.map((q) => q.close);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.15 || hi * 0.005;
  lo -= pad; hi += pad;
  const step = niceStep(hi - lo, 4), ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const x = (i) => L + (i * (W - L - Rp)) / (n - 1), y = (v) => T + ((hi - v) * (H - T - Bm)) / (hi - lo);
  CH.geo = { x, y, W, H, L, Rp, T, Bm };
  const every = n <= 8 ? 1 : Math.ceil((n - 1) / (narrow ? 4 : 6)), labels = [];
  for (let i = n - 1; i >= 1; i -= every) labels.push(i);
  const lab = (q) => (narrow || CH.per === "month" ? (CH.per === "month" && !narrow ? dShort(q.date) : String(+q.date.slice(8, 10))) : dayTxt(q.date, { weekday: "short", day: "numeric" }).replace(",", ""));
  const line = CH.pts.map((q, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(q.close).toFixed(1)}`).join("");
  const svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false">
    <g class="rc-grid">${ticks.map((v) => `<line x1="${L}" x2="${W - Rp}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${nf(v, 0)}</text>`).join("")}</g>
    <line class="rc-base" x1="${L}" x2="${W - Rp}" y1="${y(CH.base).toFixed(1)}" y2="${y(CH.base).toFixed(1)}"/>
    <g class="rc-x">${labels.map((i) => `<text x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="${i === n - 1 ? "end" : "middle"}">${esc(lab(CH.pts[i]))}</text>`).join("")}</g>
    <line class="rc-cross" id="rcCross" x1="0" x2="0" y1="${T}" y2="${H - Bm}"/>
    <path class="rc-line" d="${line}" pathLength="1"/>
    <g>${CH.pts.map((q, i) => `<circle class="rc-dot ${q.start ? "s" : dir(q.pct)}" cx="${x(i).toFixed(1)}" cy="${y(q.close).toFixed(1)}" r="4" style="--i:${i}"/>`).join("")}</g></svg>`;
  box.querySelector("svg").outerHTML = svg;
  if (chActive >= 0) setActive(chActive, false);
}
const readout = (q) => q.start ? `Before the ${CH.per}: the Nifty 50 closed at ${nf(q.close)}.`
  : `${dayTxt(q.date, { weekday: "long", day: "numeric", month: "short" })}: the Nifty 50 closed at ${nf(q.close)}${ok(q.pct) ? `, ${q.pct > 0 ? "up" : q.pct < 0 ? "down" : "flat"}${q.pct ? ` ${nf(Math.abs(q.pct))}%` : ""} on the day` : ""}.`;
function setActive(i, say = true) {
  const box = $("rcPlot");
  if (!box || !CH || !CH.geo) return;
  chActive = i;
  box.querySelectorAll(".rc-dot").forEach((d, k) => d.classList.toggle("on", k === i));
  document.querySelectorAll(".tl-i[data-pt]").forEach((li) => li.classList.toggle("hot", +li.dataset.pt === i));
  const tip = $("rcTip"), cross = $("rcCross");
  if (i < 0) { tip.hidden = true; if (cross) cross.classList.remove("on"); return; }
  const q = CH.pts[i], { x, y, W } = CH.geo, px = x(i), py = y(q.close);
  cross.classList.add("on");
  cross.style.transform = `translateX(${px.toFixed(1)}px)`;
  const was = !tip.hidden;
  tip.innerHTML = `<span class="caption-4">${q.start ? `Before the ${CH.per}` : esc(dayTxt(q.date))}</span><span class="num body-5">${nf(q.close)}</span>${q.start ? `<span class="caption-5 mute">Last ${CH.per}’s close</span>` : ok(q.pct) ? `<span class="caption-5 ${dir(q.pct)}">${pctH(q.pct)}</span>` : ""}`;
  tip.hidden = false;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  const left = px + 12 + tw > W ? px - 12 - tw : px + 12, top = Math.max(0, py - th - 8);
  if (!was) tip.style.transition = "none";
  tip.style.transform = `translate(${Math.max(0, left).toFixed(1)}px, ${top.toFixed(1)}px)`;
  if (!was) { void tip.offsetWidth; tip.style.transition = ""; }
  if (say) $("rcRead").textContent = readout(q);
}
// The chart and the tab line follow their own boxes: a window resize, the Aa text size or a scrollbar.
let repRO = null;
function wireChart() {
  chActive = -1;
  if (repRO) repRO.disconnect();
  const box = $("rcPlot"), tabs = document.querySelector(".rtabs");
  if ("ResizeObserver" in window) {
    let w = box ? box.clientWidth : 0, tw = tabs ? tabs.clientWidth : 0;
    repRO = new ResizeObserver(() => requestAnimationFrame(() => {
      const nb = $("rcPlot"), nt = document.querySelector(".rtabs");
      if (nb && nb.clientWidth !== w) { w = nb.clientWidth; drawChart(); }
      if (nt && nt.clientWidth !== tw) { tw = nt.clientWidth; placeInd(false); }
    }));
    if (box) repRO.observe(box);
    if (tabs) repRO.observe(tabs);
  }
  if (!box || !CH) return;
  const near = (e) => {
    const r = box.getBoundingClientRect(), g = CH.geo, n = CH.pts.length, z = r.width / g.W || 1;   // z: the Aa text size zoom
    return Math.max(0, Math.min(n - 1, Math.round((((e.clientX - r.left) / z - g.L) * (n - 1)) / (g.W - g.L - g.Rp))));
  };
  box.addEventListener("pointermove", (e) => { const i = near(e); if (i !== chActive) setActive(i); });
  box.addEventListener("pointerdown", (e) => setActive(near(e)));
  box.addEventListener("pointerleave", () => { if (document.activeElement !== box) setActive(-1, false); });
  box.addEventListener("focus", () => { if (chActive < 0) setActive(CH.pts.length - 1); });
  box.addEventListener("blur", () => setActive(-1, false));
  box.addEventListener("keydown", (e) => {
    const n = CH.pts.length, k = { ArrowRight: chActive + 1, ArrowLeft: chActive - 1, Home: 0, End: n - 1 }[e.key];
    if (k == null) return;
    e.preventDefault();
    setActive(Math.max(0, Math.min(n - 1, k)));
  });
}
// The Nifty move counts up from zero the first time it is seen.
let countObs = null;
function countIn(root) {
  if (calm.matches || !("IntersectionObserver" in window)) return;
  if (!countObs) countObs = new IntersectionObserver((ents) => ents.forEach((en) => {
    if (!en.isIntersecting) return;
    countObs.unobserve(en.target);
    const el = en.target, to = Number(el.dataset.count), t0 = performance.now(), dur = 1100;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur), v = to * (1 - Math.pow(1 - p, 4));
      el.textContent = pctTxt(Math.round(v * 100) / 100);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(() => { el.textContent = pctTxt(to); }, dur + 150);
  }), { rootMargin: "0px 0px -10% 0px" });
  root.querySelectorAll("[data-count]").forEach((el) => { el.textContent = pctTxt(0); countObs.observe(el); });
}
// On Today, a line that a new report is ready, until it has been opened.
function repNudge() {
  const r = newestRep();
  if (!r || opened(r.id) || !r.generated_at || Date.now() - new Date(r.generated_at) > 8 * 864e5) return "";
  return `<section class="rnudge" aria-labelledby="rnT"><p class="kick"><span class="title-4">New ${r.kind === "month" ? "monthly" : "weekly"} report</span><span class="caption-5 mute">${esc(r.label)}, ${esc(r.span)}</span></p>
    ${r.headline ? `<h3 class="heading-6" id="rnT">${esc(r.headline)}</h3>` : `<h3 class="heading-6" id="rnT">${esc(r.label)}</h3>`}<p><button type="button" class="linkish body-5" data-gorep="${esc(r.id)}">Read the report</button></p></section>`;
}

/* ---------------- 3. calendar: from tomorrow (today's events sit in Today) ---------------- */
const CAL_TABS = [["all", "Everything"], ["big", "Big events"], ["india", "India"], ["world", "World"], ["ipo", "IPOs"], ["results", "Results"]];
const monday = (iso) => addDays(iso, -((weekday(iso) + 6) % 7));
function renderCalendar() {
  const t = istNow(), tm = addDays(t.iso, 1);
  const all = cal().filter((e) => e.date > t.iso);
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
      body += `<section class="cday"><h4 class="title-2 dh">${esc(dayTxt(e.date, { weekday: "long", day: "numeric", month: "long" }))}${e.date === tm ? `<span class="rel">Tomorrow</span>` : ""}</h4><ul class="evs">`;
      day = e.date;
    }
    body += evRow(e, false);
  }
  if (day) body += "</ul></section>";
  $("v-calendar").innerHTML = secHead("calendar", "Calendar", `From ${dayTxt(tm, { weekday: "long", day: "numeric", month: "long" })}`,
      "Results of Nifty 500 companies, IPOs on NSE, RBI and Fed decisions, market holidays and the biggest data releases from the US, Europe, the UK, Japan and China. Times are India time. A magenta square marks a big event.")
    + `<div class="cal-tools"><div class="tabs" role="group" aria-label="Show events">${CAL_TABS.map(([id, l]) => `<button type="button" data-cal="${id}" aria-pressed="${S.cal === id}">${l}</button>`).join("")}</div>
      ${smeN ? `<label class="check"><input type="checkbox" id="smeBox"${S.sme ? " checked" : ""}> Show ${smeN} SME IPO dates</label>` : ""}</div>
    ${body || `<div class="empty"><h3 class="heading-6">Nothing here</h3><p class="body-6 mute">${all.length ? "No events match this filter. Try Everything." : "The calendar fills from NSE, the Fed, the RBI and Forex Factory at each update."}</p></div>`}`;
}

/* ---------------- 4. rupee ---------------- */
const rupeeCls = (v) => dir(-(v || 0));
const fxLegend = () => `<p class="legend caption-4"><span class="down"><i class="ar u" aria-hidden="true"></i>Red: the currency got dearer, the rupee weakened</span><span class="up"><i class="ar d" aria-hidden="true"></i>Green: the currency got cheaper, the rupee strengthened</span></p>`;
function renderRupee() {
  const rows = (D && D.fx) || [];
  const v = $("v-rupee");
  if (!rows.length) { v.innerHTML = secHead("rupee", "Rupee", "Rupees per unit", "") + `<div class="empty"><h3 class="heading-6">No currency rates right now</h3><p class="body-6 mute">They come back with the next update, within 30 minutes.</p></div>`; return; }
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
  v.innerHTML = secHead("rupee", "Rupee", "Rupees per unit of each currency", "On the range bars the rupee is strongest on the left.")
    + `<div class="fx-top"><p class="fx-lead">${lead.join(" ")}</p>${fxLegend()}</div>
    <div class="scroll" tabindex="0" role="region" aria-label="Rupee against seven currencies"><table class="tbl">
      <thead><tr><th scope="col">Currency</th><th scope="col">Rupees</th><th scope="col">Day</th><th scope="col">1 week</th><th scope="col" class="lo">1 month</th><th scope="col" class="lo">1 year</th><th scope="col" class="lo">52 week range</th><th scope="col" class="lo txt">Source</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><th scope="row">${esc(r.name)}<span class="sm">${r.unit > 1 ? `per ${r.unit}, ` : ""}${esc(r.code)}</span></th><td>₹${nf(r.price)}</td>
        <td class="${rupeeCls(r.pct)}">${pctH(r.pct)}</td><td class="${rupeeCls(r.week_pct)}">${pctH(r.week_pct)}</td><td class="lo ${rupeeCls(r.month_pct)}">${pctH(r.month_pct)}</td><td class="lo ${rupeeCls(r.year_pct)}">${pctH(r.year_pct)}</td>
        <td class="lo rcell">${rng("", r.year_low, r.year_high, r.price, "", 2, "52 week range") || "–"}</td><td class="lo txt caption-5">${esc(r.source)}</td></tr>`).join("")}</tbody></table></div>
    <p class="caption-5 mute fx-note">Business Insider for live rates, the European Central Bank's daily reference rates (via Frankfurter) for history. The UAE dirham is pegged at 3.6725 to the dollar, so its rate follows the dollar.</p>`;
}

/* ---------------- 5. prices (sector moves and fund flows are in the briefing, not repeated here) ---------------- */
const td = (v, cls = "") => `<td class="${cls} ${dir(v)}">${pctH(v)}</td>`;
const rcell = (lo, hi, v, cls = "", name = "") => `<td class="rcell ${cls}">${rng("", lo, hi, v, "", 2, name) || "–"}</td>`;
const verb = (q) => !q || !ok(q.pct) ? "" : !q.pct ? `${q.name} flat` : `${q.name} ${q.pct > 0 ? "up" : "down"} ${nf(Math.abs(q.pct))}%`;
const table = (label, head, body) => `<div class="scroll" tabindex="0" role="region" aria-label="${esc(label)}"><table class="tbl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
function renderPrices() {
  const m = M(), I = m.indices || {};
  const st = parseTrade((m.status || {}).trade_date);
  const ix = ["NIFTY 50", "SENSEX", "NIFTY NEXT 50", "NIFTY BANK", "NIFTY FIN SERVICE", "NIFTY MIDCAP 100", "NIFTY SMLCAP 100", "INDIA VIX"].map((k) => I[k]).filter(Boolean);
  const n = I["NIFTY 50"];
  const fh = fromHigh(n);
  const ixHead = n && ok(n.pct) ? `Nifty ${n.pct >= 0 ? "rose" : "fell"} ${nf(Math.abs(n.pct))}%${fh ? ` and is ${fh.charAt(0).toLowerCase()}${fh.slice(1)}` : ""}` : "Indian indices";
  const gl = m.global || [];
  const cm = m.commodities || [];
  const c = (k) => cm.find((q) => q.name === k);
  $("v-prices").innerHTML = secHead("prices", "Prices", st ? `Session of ${dayTxt(st.iso, { weekday: "long", day: "numeric", month: "long" })}${st.min != null ? `, ${ampm(st.min)}` : ""}` : "",
      "Indian indices from NSE. World markets and commodities as last reported. The magenta dot marks the current level between the low and the high. Sector moves and fund flows are in the briefing under News.")
    + `<section class="p-sec"><h3 class="heading-6">${esc(ixHead)}</h3><p class="caption-5 mute">Indian indices</p>
      ${table("Indian indices", `<th scope="col">Index</th><th scope="col">Last</th><th scope="col" class="lo">Change</th><th scope="col">Day</th><th scope="col" class="lo">Day range</th><th scope="col" class="lo">52 week range</th><th scope="col" class="lo">1 week</th><th scope="col">1 month</th><th scope="col" class="lo">1 year</th><th scope="col" class="lo">P/E</th>`,
        ix.map((q) => `<tr><th scope="row">${esc(q.name)}</th><td>${nf(q.price)}</td><td class="lo ${dir(q.change)}">${sign(q.change)}</td>${td(q.pct)}${rcell(q.low, q.high, q.price, "lo", "Day range")}${rcell(q.year_low, q.year_high, q.price, "lo", "52 week range")}${td(q.week_pct, "lo")}${td(q.month_pct)}${td(q.year_pct, "lo")}<td class="lo">${q.pe ? nf(q.pe, 1) : "–"}</td></tr>`).join(""))}</section>
    <section class="p-sec"><h3 class="heading-6">${gl.length ? `${gl.filter((q) => q.pct > 0).length} of ${gl.length} world indices rose` : "World markets"}</h3><p class="caption-5 mute">World markets, last close or live level</p>
      ${table("World markets", `<th scope="col">Index</th><th scope="col" class="lo txt">Region</th><th scope="col">Last</th><th scope="col">Day</th><th scope="col" class="lo">1 week</th><th scope="col">1 month</th>`, gl.map((q) => `<tr><th scope="row">${esc(q.name)}</th><td class="lo txt">${esc(q.region || "")}</td><td>${nf(q.price)}</td>${td(q.pct)}${td(q.week_pct, "lo")}${td(q.month_pct)}</tr>`).join(""))}</section>
    <section class="p-sec"><h3 class="heading-6">${esc([verb(c("Gold")), verb(c("Brent crude"))].filter(Boolean).join(", ") || "Commodities")}</h3><p class="caption-5 mute">Commodities and crypto. Gold and silver are international prices in US dollars per ounce.</p>
      ${table("Commodities", `<th scope="col">Name</th><th scope="col" class="lo txt">Unit</th><th scope="col">Last</th><th scope="col" class="lo">Change</th><th scope="col">Day</th>`, cm.filter((q) => q.name !== "USD/INR").map((q) => `<tr><th scope="row">${esc(q.name)}</th><td class="lo txt">${esc(q.unit || "")}</td><td>${nf(q.price)}</td><td class="lo ${dir(q.change)}">${sign(q.change)}</td>${td(q.pct)}</tr>`).join("") || `<tr><td colspan="5">Commodity prices are not available right now.</td></tr>`)}</section>`;
}

/* ---------------- the story sheet ---------------- */
function exHTML(s) {
  const e = s.explainer || (B && B.explainers && B.explainers[s.id]);
  let h = `<div class="ex"><p class="caption-5 mute">${esc(s.source)}, ${esc(istFmt(s.published, LONG))}</p><h2 class="heading-5 ex-title" id="sheetTitle">${esc(s.title)}</h2>`;
  if (e) {
    h += `<h3 class="title-3">What happened</h3>${(e.what || []).map((p) => `<p class="body-3">${esc(p)}</p>`).join("")}`;
    if (e.why) h += `<h3 class="title-3">Why it matters</h3><p class="body-3">${esc(e.why)}</p>`;
    if (e.impact) h += `<div class="impact"><h3 class="title-3">Market impact</h3><p class="body-3">${esc(e.impact)}</p></div>`;
    if (e.numbers && e.numbers.length) h += `<h3 class="title-3">Key numbers</h3><ul class="ex-nums">${e.numbers.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    h += `<p class="caption-5 mute">AI explainer written from the ${esc(e.from || "article")}${e.via ? ` (${esc(e.via)})` : ""}.</p>`;
  } else {
    h += `${s.summary ? `<p class="body-3">${esc(s.summary)}</p>` : ""}<p class="caption-5 mute">No AI explainer for this story. Explainers are written for the most important stories in each briefing.</p>`;
  }
  const others = (s.sources || []).filter((o) => o.link !== s.link);
  if (others.length) h += `<p class="caption-5 mute">Also covered by ${others.map((o) => `<a href="${esc(o.link)}" target="_blank" rel="noopener noreferrer">${esc(o.source)}</a>`).join(", ")}</p>`;
  h += `<a class="read" href="${esc(s.link)}" target="_blank" rel="noopener noreferrer">Read the full article on ${esc(s.source)} <svg class="i" aria-hidden="true"><use href="#i-out"/></svg></a>`;
  const nx = nextUnread(s.id);
  if (nx) h += `<button type="button" class="nx" data-next="${esc(nx.id)}"><span class="caption-5 mute">Next unread story</span><span class="title-3">${esc(nx.title)}</span></button>`;
  return h + "</div>";
}
// The next story you have not read, in the order the page shows them: today first, then yesterday.
function nextUnread(id) {
  if (!D) return null;
  const t = istNow().iso, list = [...dayStories(t), ...dayStories(addDays(t, -1))].flatMap((g) => g.list);
  const i = list.findIndex((x) => x.id === id);
  const order = i < 0 ? list : list.slice(i + 1).concat(list.slice(0, i));
  return order.find((x) => x.id !== id && !H.read[x.id]) || null;
}
function openSheet(id) {
  const s = story(id);
  if (!s) return;
  $("sheetBody").innerHTML = `<button type="button" class="x" aria-label="Close"><svg class="i" aria-hidden="true"><use href="#i-x"/></svg></button>${exHTML(s)}`;
  const dlg = $("sheet");
  if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); }
  else { dlg.scrollTop = 0; $("sheetBody").querySelector(".x").focus(); }   // a second showModal would throw
  markRead(id);
}

/* ---------------- alerts (Telegram), a page of its own ---------------- */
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
  $("v-alerts").innerHTML = `<p class="back"><a class="linkish body-5" href="#${esc(S.sec === "alerts" ? "today" : S.sec)}" data-go="back">Back to the page</a></p>`
    + secHead("alerts", "Telegram alerts", "", "A morning digest and a message when the market makes a big move, sent to your Telegram by your own bot.")
    + `<div class="al"><section>${status}</section>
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

/* ---------------- the page and its navigation ----------------
   All five sections are on the page at once and follow one another as you scroll. The nav marks the
   section in view and jumps to any of them. Alerts is not part of the scroll: it replaces the page
   until you go back. */
function renderPage() {
  S.day = istNow().iso;
  renderToday(); renderNews(); renderReports(); renderCalendar(); renderRupee(); renderPrices();
  glossary($("v-today")); glossary($("v-news")); glossary($("v-reports"));
  placeTips();
  rollNumbers($("v-today"));
  growIn($("v-news"));
  if (!$("v-alerts").hidden) renderAlerts();
}
const navOffset = () => (innerWidth >= 1024 ? 72 : 8);
let navLock = 0;
function setCurrent(id) {
  S.sec = id;
  document.querySelectorAll(".nav a").forEach((a) => (a.dataset.v === id ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
}
function jump(id, smooth) {
  const el = $(`v-${id}`);
  if (!el) return;
  navLock = Date.now();
  setCurrent(id);
  // Land with the section's header rule just under the nav. Today, near the top of the page, goes to the very top.
  const head = el.querySelector(".sec-h") || el;
  const y = head.getBoundingClientRect().top + scrollY;
  const top = id === "today" && y < innerHeight ? 0 : Math.max(0, y - navOffset() - 16);
  scrollTo({ top, behavior: smooth && !calm.matches ? "smooth" : "auto" });
  const h = $(`h-${id}`);
  if (h) h.focus({ preventScroll: true });
}
let pageY = 0;
function showAlerts(on) {
  const was = !$("v-alerts").hidden;
  if (on === was) return;
  if (on) pageY = scrollY;
  for (const s of SECTIONS) $(`v-${s}`).hidden = on;
  $("v-alerts").hidden = !on;
  if (on) { renderAlerts(); setCurrent("alerts"); scrollTo({ top: 0, behavior: "auto" }); $("h-alerts").focus({ preventScroll: true }); }
}
function route(first) {
  const v = decodeURIComponent(location.hash.slice(1)).split("/")[0];
  if (v === "alerts") { showAlerts(true); return; }
  const fromAlerts = !$("v-alerts").hidden;
  showAlerts(false);
  // older links used #news/<section>, #brief or a section id: they all land on News
  const target = SECTIONS.includes(v) ? v : (v === "brief" || (D && D.sections.some((s) => s.id === v))) ? "news" : null;
  if (target) jump(target, !first && !fromAlerts);
  else if (fromAlerts) { scrollTo({ top: pageY, behavior: "auto" }); }
  else setCurrent("today");
}
function go(id) {
  if (id === "alerts") { if ($("v-alerts").hidden) { history.pushState(null, "", "#alerts"); showAlerts(true); } return; }
  const fromAlerts = !$("v-alerts").hidden;
  showAlerts(false);
  history.replaceState(null, "", `#${id}`);
  jump(id, !fromAlerts);
}
// Mark the section in view while scrolling, and keep the address on it so a reload returns there.
let spy = null;
function wireSpy() {
  if (spy || !("IntersectionObserver" in window)) return;
  const vis = new Map();
  spy = new IntersectionObserver((ents) => {
    ents.forEach((en) => vis.set(en.target.id.slice(2), en.isIntersecting));
    if (Date.now() - navLock < 1000 || !$("v-alerts").hidden) return;
    const cur = SECTIONS.find((s) => vis.get(s));
    if (cur && cur !== S.sec) { setCurrent(cur); history.replaceState(null, "", `#${cur}`); }
  }, { rootMargin: "-30% 0px -60% 0px" });
  SECTIONS.forEach((s) => spy.observe($(`v-${s}`)));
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
const deviceFlag = (on) => { try { if (on) localStorage.setItem("nd-device", "1"); else localStorage.removeItem("nd-device"); } catch (e) { /* storage blocked */ } };
const saveDeviceKey = (o) => idb("readwrite", (s) => s.put({ id: kid(o), key: keys[kid(o)] }, "device")).then(() => deviceFlag(true)).catch(() => null);
const forgetDeviceKey = () => { deviceFlag(false); return idb("readwrite", (s) => s.delete("device")).catch(() => null); };
function oldPassword() {
  try {
    const l = localStorage.getItem(OLD_PW), s = sessionStorage.getItem(OLD_PW);
    return l ? { pw: l.trim(), keep: true } : s ? { pw: s.trim(), keep: false } : null;
  } catch (e) { return null; }
}
function dropOldPassword() { try { localStorage.removeItem(OLD_PW); sessionStorage.removeItem(OLD_PW); } catch (e) { /* storage blocked */ } }
const pageParts = () => document.querySelectorAll("body > .skip, body > .top, body > .day, body > .nav, body > main, body > .foot");

let capsOn = false;
let lockRaw = null, lockOpen = false;
function hideLock() {
  lockOpen = false;
  $("lock").hidden = true;
  pageParts().forEach((el) => (el.inert = false));
  document.documentElement.classList.remove("gate");
}
// The lock can open before the data arrives (gate.js); the form waits for it.
function showLock(raw) {
  if (raw) lockRaw = raw;
  if (lockOpen) return;
  lockOpen = true;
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
    const raw = lockRaw;
    if (!raw) { err("The page is still loading. Try again in a moment."); return; }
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
    hideLock();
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
async function getBrief(file) {
  if (!file) return null;
  if (BR[file] === undefined) { try { BR[file] = await unseal(await fetchRaw(`data/briefings/${file}`)); } catch (e) { BR[file] = null; } }
  return BR[file];
}
// Today's two short briefs, and the briefing shown in full under News (the latest unless one was picked).
async function loadBriefs() {
  const { am, pm } = todaysBriefs();
  if (!briefFile || !(D.briefings || []).some((b) => b.file === briefFile)) briefFile = D.latest_briefing || null;
  await Promise.all([am && getBrief(am.file), pm && getBrief(pm.file), getBrief(briefFile)]);
  B = (briefFile && BR[briefFile]) || null;
}
function indexStories() {
  for (const k of Object.keys(lookup)) delete lookup[k];
  for (const sec of D.sections) for (const s of sec.stories) lookup[s.id] = s;
}
function renderHeader() {
  const age = Math.round((Date.now() - new Date(D.generated_at)) / 60000);
  const late = age > 75;  // updates come about every 30 minutes, so this means GitHub skipped some
  const ago = age < 120 ? `${age} min ago` : age < 2880 ? `${Math.round(age / 60)} h ago` : `${Math.round(age / 1440)} days ago`;
  $("stamp").innerHTML = `Updated ${esc(istFmt(D.generated_at, { hour: "numeric", minute: "2-digit" }))}${late ? `, ${ago}` : `<span class="stamp-x">, India time</span>`}`;
  $("stamp").classList.toggle("late", late);
  $("stamp").title = late ? "The page normally updates about every 30 minutes. GitHub has skipped some updates." : "";
  const f = D.feeds || { ok: 0, total: 0, failed: [] };
  $("footStats").textContent = `${f.ok} of ${f.total} feeds answered at the last update${(f.failed || []).length ? ` (not responding: ${f.failed.join(", ")})` : ""}. ${D.politics_hidden || 0} politics stories hidden.`;
}

let booted = false;
async function boot() {
  D.sections = Array.isArray(D.sections) ? D.sections : [];
  indexStories();
  recordVisit();
  renderHeader();
  await Promise.all([loadBriefs(), loadReport()]);
  renderDay();
  renderHabit();
  renderPage();
  wireSpy();
  route(true);
  if (!booted) {
    booted = true;
    setInterval(tick, 30 * 1000);
    setInterval(refresh, 10 * 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (document.hidden) markSeen(); else { tick(); refresh(); } });
    addEventListener("pagehide", markSeen);
  }
}
// Every 30 seconds: the status line, the update time, and at midnight a fresh Today (yesterday moves to News).
async function tick() {
  if (!D) return;
  const changed = renderDay();
  renderHeader();
  if (istNow().iso !== S.day) {
    recordVisit(); renderHabit(); S.open.clear();
    await Promise.all([loadBriefs(), loadReport()]);
    renderPage();
    $("edStatus").textContent = "A new day: Today starts again, and yesterday’s stories moved to News.";
  } else if (changed) { renderToday(); glossary($("v-today")); rollNumbers($("v-today")); }
}
let lastCheck = Date.now();
async function refresh() {
  if (Date.now() - lastCheck < 2 * 60 * 1000) return;
  lastCheck = Date.now();
  try {
    const nd = await unseal(await fetchRaw("data/latest.json"));
    if (!nd || nd.generated_at === D.generated_at) return;
    const wasLatest = briefFile === D.latest_briefing, nw = newestRep(), wasNewest = !nw || repId === nw.id;
    D = nd;
    D.sections = Array.isArray(D.sections) ? D.sections : [];
    if (wasLatest) briefFile = D.latest_briefing;
    indexStories();
    await Promise.all([loadBriefs(), loadReport(wasNewest)]);
    renderHeader();
    renderDay();
    renderPage();
  } catch (e) { /* try again at the next check */ }
}

async function start() {
  renderDay();
  const gated = document.documentElement.classList.contains("gate");
  if (gated) showLock();
  let raw;
  try {
    raw = await fetchRaw("data/latest.json");
  } catch (e) {
    if (gated) $("lockErr").textContent = "Couldn't load the news. Check your connection, then refresh the page.";
    $("v-today").innerHTML = `<div class="empty"><h2 class="heading-6">Couldn't load the news</h2><p class="body-6 mute">Check your connection, then refresh the page.</p></div>`;
    return;
  }
  if (raw.locked !== 1) { hideLock(); D = raw; boot(); return; }
  $("lockBtn").hidden = false;
  const rec = await getDeviceKey();
  if (rec && rec.key && rec.id === kid(raw)) keys[rec.id] = rec.key;
  const old = oldPassword();
  if (!keys[kid(raw)] && old) PW = old.pw;
  try { D = await unseal(raw); } catch (e) { D = null; }
  if (D && old && !rec && old.keep) await saveDeviceKey(raw);
  dropOldPassword();
  if (D) { if (rec) deviceFlag(true); hideLock(); boot(); return; }
  if (rec) await forgetDeviceKey();
  delete keys[kid(raw)];
  PW = null;
  showLock(raw);
}

/* ---------------- events ---------------- */
document.addEventListener("click", (e) => {
  // Skip to content moves focus to the section in view without changing the address.
  if (e.target.closest(".skip")) {
    e.preventDefault();
    const el = $("v-alerts").hidden ? $(`v-${S.sec}`) || $("main") : $("v-alerts");
    scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + scrollY - navOffset()), behavior: "auto" });
    $("main").focus({ preventScroll: true });
    return;
  }
  // Nav items, the logo, the bell and Back jump within the page instead of reloading it.
  const navA = e.target.closest(".nav a, a.brand, a.bell, [data-go]");
  if (navA && D) {
    e.preventDefault();
    const id = (navA.getAttribute("href") || "#today").slice(1).split("/")[0];
    go(SECTIONS.includes(id) || id === "alerts" ? id : "today");
    return;
  }
  const hd = e.target.closest("[data-open]");
  if (hd) { openSheet(hd.dataset.open); return; }
  const nx = e.target.closest(".nx");
  if (nx) { openSheet(nx.dataset.next); return; }
  const chip = e.target.closest(".chip");
  if (chip) { openSheet(chip.dataset.id); return; }
  if (e.target.closest(".x")) { $("sheet").close(); return; }
  const more = e.target.closest("[data-more]");
  if (more) {
    const id = more.dataset.more, [day, secId] = id.split(":"), opening = !S.open.has(id);
    if (opening) S.open.add(id); else S.open.delete(id);
    const g = dayStories(day).find((x) => x.sec.id === secId), el = more.closest(".topic");
    if (g && el) {
      el.outerHTML = topicBlock(g.sec, g.list, day, day === istNow().iso ? "today" : "yesterday", opening ? 3 : -1);
      const btn = document.querySelector(`[data-more="${CSS.escape(id)}"]`);
      if (btn) btn.focus({ preventScroll: true });
      if (!opening) { const t = document.querySelector(`[data-topic="${CSS.escape(id)}"]`); if (t && t.getBoundingClientRect().top < 0) t.scrollIntoView({ block: "start", behavior: "auto" }); }
    }
    return;
  }
  const rt = e.target.closest(".rtab[data-rep]");
  if (rt) { if (rt.getAttribute("aria-selected") !== "true") selectRep(rt.dataset.rep); return; }
  const rm = e.target.closest("[data-rmonth]");
  if (rm) {
    const m = rm.dataset.rmonth, best = reps().filter((r) => r.to.slice(0, 7) === m).sort((a, b) => (b.kind === "month") - (a.kind === "month") || b.to.localeCompare(a.to))[0];   // the whole month first
    if (best && best.id !== repId) selectRep(best.id).then(() => { const b = document.querySelector(`[data-rmonth="${m}"]`); if (b) b.focus(); });
    return;
  }
  const rr = e.target.closest("[data-rretry]");
  if (rr) { const en = reps().find((r) => r.id === rr.dataset.rretry); if (en) { delete RP[en.file]; selectRep(en.id, false, true); } return; }
  const gr = e.target.closest("[data-gorep]");
  if (gr) { const id = gr.dataset.gorep; go("reports"); if (id !== repId) selectRep(id); return; }
  const qo = e.target.closest(".qz-o");
  if (qo && !qo.disabled) { answer(qo); return; }
  if (e.target.closest("#todNext")) { todOff++; const b = $("p-term-of-the-day-b"); if (b) { b.innerHTML = todBody(); $("todNext").focus(); } return; }
  const br = e.target.closest("[data-brief]");
  if (br) {
    briefFile = br.dataset.brief;
    getBrief(briefFile).then(() => {
      B = BR[briefFile] || null; renderNews(); glossary($("v-news")); growIn($("v-news")); placeTips();
      const t = $("fullBrief"); navLock = Date.now(); setCurrent("news");
      if (t) { scrollTo({ top: Math.max(0, t.getBoundingClientRect().top + scrollY - navOffset()), behavior: calm.matches ? "auto" : "smooth" }); t.focus({ preventScroll: true }); }
    });
    return;
  }
  const cb = e.target.closest("[data-cal]");
  if (cb) { S.cal = cb.dataset.cal; renderCalendar(); document.querySelector(`[data-cal="${S.cal}"]`).focus(); return; }
  const fb = e.target.closest("[data-fold]");
  if (fb) {
    const id = fb.dataset.fold, body = $(`${id}-b`);
    if (folded.has(id)) folded.delete(id); else folded.add(id);
    body.hidden = folded.has(id);
    fb.firstChild.nodeValue = folded.has(id) ? "Show" : "Hide";
    return;
  }
  const term = e.target.closest(".term");
  document.querySelectorAll(".gl.on").forEach((g) => { if (!term || g !== term.parentElement) g.classList.remove("on"); });
  if (term) { const g = term.parentElement; g.classList.remove("quiet"); g.classList.toggle("on"); placeTip(g); return; }
  const jumpB = e.target.closest("[data-jump]");
  if (jumpB) {
    const h = document.getElementById(`${jumpB.dataset.jump}-h`);
    if (h) { navLock = Date.now(); h.scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "start" }); h.focus({ preventScroll: true }); }
    return;
  }
  if (e.target.closest("#toLatest")) {
    briefFile = D.latest_briefing;
    getBrief(briefFile).then(() => { B = BR[briefFile] || null; renderNews(); glossary($("v-news")); growIn($("v-news")); $("edStatus").textContent = "Loaded the latest briefing."; });
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "smeBox") { S.sme = e.target.checked; renderCalendar(); $("smeBox").focus(); }
  if (e.target.id === "arch") {
    $("edStatus").textContent = "";
    briefFile = e.target.value;
    getBrief(briefFile).then(() => {
      B = BR[briefFile] || null;
      renderNews(); glossary($("v-news")); growIn($("v-news")); placeTips(); $("arch").focus();
      if (B) $("edStatus").textContent = `Loaded the ${B.mode === "morning" ? "morning" : "evening"} briefing of ${dayTxt(B.date, { weekday: "long", day: "numeric", month: "long" })}.`;
    });
  }
});
$("sheet").addEventListener("click", (e) => { if (e.target === $("sheet")) $("sheet").close(); });
// Report tabs: the arrow keys, Home and End move between the reports that are ready.
document.addEventListener("keydown", (e) => {
  const t = e.target.closest && e.target.closest(".rtab");
  if (!t || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  const tabs = [...document.querySelectorAll(".rtab[data-rep]")], i = tabs.indexOf(t);
  if (!tabs.length) return;
  e.preventDefault();
  const k = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (Math.max(0, i) + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  selectRep(tabs[k].dataset.rep, true);
});
// A day in the report's timeline lights up its point on the chart, and the other way round.
document.addEventListener("mouseover", (e) => {
  const li = e.target.closest && e.target.closest(".tl-i[data-pt]");
  if (li && !li.contains(e.relatedTarget)) setActive(+li.dataset.pt, false);
});
document.addEventListener("mouseout", (e) => {
  const li = e.target.closest && e.target.closest(".tl-i[data-pt]");
  if (li && !li.contains(e.relatedTarget) && document.activeElement !== $("rcPlot")) setActive(-1, false);
});
document.addEventListener("focusin", (e) => { const li = e.target.closest && e.target.closest(".tl-i[data-pt]"); if (li) setActive(+li.dataset.pt, false); });
document.addEventListener("focusout", (e) => {
  const li = e.target.closest && e.target.closest(".tl-i[data-pt]"), to = e.relatedTarget;
  if (li && !(to && (li.contains(to) || to === $("rcPlot")))) setActive(-1, false);
});

$("lockBtn").addEventListener("click", async () => { await forgetDeviceKey(); dropOldPassword(); location.reload(); });

// Aa menu: text size and theme, kept in this browser. gate.js applies them before the first paint.
const disp = $("disp");
function savePref(key, val) { try { if (val) localStorage.setItem(key, val); else localStorage.removeItem(key); } catch (e) {} }
function showPrefs() {
  const r = document.documentElement;
  disp.querySelectorAll("[data-size-set]").forEach((b) => b.setAttribute("aria-pressed", String((r.dataset.size || "") === b.dataset.sizeSet)));
  disp.querySelectorAll("[data-theme-set]").forEach((b) => b.setAttribute("aria-pressed", String((r.dataset.theme || "") === b.dataset.themeSet)));
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const dark = r.dataset.theme ? r.dataset.theme === "dark" : (m.media || "").includes("dark");
    m.content = dark ? "#181818" : "#FFFFFF";
  });
}
disp.addEventListener("click", (e) => {
  const r = document.documentElement;
  const sz = e.target.closest("[data-size-set]"), th = e.target.closest("[data-theme-set]");
  if (sz) { if (sz.dataset.sizeSet) r.dataset.size = sz.dataset.sizeSet; else delete r.dataset.size; savePref("nd-size", sz.dataset.sizeSet); }
  if (th) { if (th.dataset.themeSet) r.dataset.theme = th.dataset.themeSet; else delete r.dataset.theme; savePref("nd-theme", th.dataset.themeSet); }
  if (sz || th) showPrefs();
  if (sz) { placeTips(); drawChart(); placeInd(false); }
});
disp.addEventListener("keydown", (e) => { if (e.key === "Escape" && disp.open) { disp.open = false; disp.querySelector("summary").focus(); } });
document.addEventListener("click", (e) => { if (disp.open && !disp.contains(e.target)) disp.open = false; });
showPrefs();
// Tips: Escape hides an open tip without moving focus; leaving it with focus or pointer resets it.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  document.querySelectorAll(".gl").forEach((g) => { if (g.classList.contains("on") || g.matches(":hover, :focus-within")) { g.classList.remove("on"); g.classList.add("quiet"); } });
});
document.addEventListener("focusout", (e) => { const g = e.target.closest && e.target.closest(".gl"); if (g) g.classList.remove("on", "quiet"); });
// Placing again as a tip opens covers any layout shift since the last placement.
document.addEventListener("focusin", (e) => { const g = e.target.closest && e.target.closest(".gl"); if (g) placeTip(g); });
document.addEventListener("mouseover", (e) => { const g = e.target.closest && e.target.closest(".gl"); if (g && !g.contains(e.relatedTarget)) placeTip(g); });
document.addEventListener("mouseout", (e) => { const g = e.target.closest && e.target.closest(".gl"); if (g && !g.contains(e.relatedTarget)) g.classList.remove("quiet"); });
window.addEventListener("hashchange", () => { if (D) route(false); });
window.addEventListener("popstate", () => { if (D) route(false); });
new IntersectionObserver(([en]) => document.querySelector(".nav").classList.toggle("stuck", !en.isIntersecting)).observe(document.querySelector(".nav-sentinel"));
let progTick = false;
addEventListener("scroll", () => {
  if (progTick) return;
  progTick = true;
  requestAnimationFrame(() => {
    progTick = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    $("progress").style.setProperty("--p", max > 0 ? Math.min(1, Math.max(0, scrollY / max)).toFixed(4) : "0");
  });
}, { passive: true });

start();
}
