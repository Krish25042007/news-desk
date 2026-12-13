"""Weekly and monthly reports: what happened in the market over the past 7 days, and over a month.

A week runs Saturday to Friday. Its report is written on Saturday after 10 am India time. A month is the
calendar month; its report is written on the 1st of the next month after 10 am.

Figures come from data sources only:
  NSE daily index history     Nifty 50, Bank Nifty, Midcap, Smallcap, India VIX and 15 sector indices
  NSE FII/DII figures         kept day by day in state/flows.json
  Moneycontrol                Sensex (one week change) when the day by day record does not cover the period
  ECB reference rates         USD/INR
  The page's own record       gold, Brent crude, Sensex, kept day by day in state/market_days.json
  Yahoo Finance               gold and Brent futures closes, when the page's record does not reach back far enough
Gemini writes the words only, from the briefings of the period (kept as short digests in state/digests)
and, for a month, from that month's weekly reports.
"""
import json
import time
from datetime import date, datetime, timedelta, timezone

import requests

import ai
import markets
import sources as S

HIST_URL = "https://www.nseindia.com/api/historicalOR/indicesHistory"
# name on the page -> name NSE's history service answers to
INDEX_HIST = {
    "Nifty 50": "NIFTY 50", "Bank Nifty": "NIFTY BANK", "Nifty Midcap 100": "NIFTY MIDCAP 100",
    "Nifty Smallcap 100": "NIFTY SMALLCAP 100", "India VIX": "INDIA VIX",
}
SECTOR_HIST = {
    "IT": "NIFTY IT", "Auto": "NIFTY AUTO", "Pharma": "NIFTY PHARMA", "FMCG": "NIFTY FMCG", "Metal": "NIFTY METAL",
    "Realty": "NIFTY REALTY", "PSU Bank": "NIFTY PSU BANK", "Private Bank": "NIFTY PRIVATE BANK",
    "Energy": "NIFTY ENERGY", "Media": "NIFTY MEDIA", "Oil & Gas": "NIFTY OIL & GAS",
    "Consumer Durables": "NIFTY CONSUMER DURABLES", "Healthcare": "NIFTY HEALTHCARE INDEX",
    "Chemicals": "NIFTY CHEMICALS", "Cement": "NIFTY CEMENT", "Financial Services": "NIFTY FINANCIAL SERVICES",
}
# Yahoo Finance daily futures closes, used when the page's own record (begun 13 Dec 2026) has no close from
# before the period. Both ends of the move then come from Yahoo, so it compares like with like.
YAHOO_HIST = {"Gold": "GC=F", "Brent crude": "BZ=F"}
FIRST_WEEK_END = date(2026, 12, 11)   # the page started on 6 Dec 2026: no report before this week
FIRST_MONTH = "2026-12"
DUE_HOUR = 10                          # India time, after the morning briefing
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December"]


# ---------------------------------------------------------------- when
def last_friday(today):
    """The Friday that ended the last complete week (never today)."""
    back = (today.weekday() - 4) % 7 or 7
    return today - timedelta(days=back)


def week_of(friday):
    start = friday - timedelta(days=6)
    n = (friday.day - 1) // 7 + 1
    return {"kind": "week", "id": f"week-{friday.isoformat()}", "from": start.isoformat(), "to": friday.isoformat(),
            "label": f"Week {n} of {MONTHS[friday.month - 1]}",
            "span": f"{_d(start)} to {_d(friday)}"}


def month_of(year, month):
    first = date(year, month, 1)
    last = (date(year + (month == 12), month % 12 + 1, 1) - timedelta(days=1))
    return {"kind": "month", "id": f"month-{first:%Y-%m}", "from": first.isoformat(), "to": last.isoformat(),
            "label": f"{MONTHS[month - 1]} {year}", "span": f"{_d(first)} to {_d(last)}"}


def _d(d):
    return f"{d.day} {MONTHS[d.month - 1][:3]}"


def due(now_ist, have, force=None):
    """The report to write now, if any: the last complete week first, then the last complete month.
    Only the most recent week and month are ever considered, so a report removed by age is never rewritten."""
    today = now_ist.date()
    fri = last_friday(today)
    week = week_of(fri)
    if force == "week":
        return week
    first = today.replace(day=1)
    prev = first - timedelta(days=1)
    month = month_of(prev.year, prev.month)
    if force == "month":
        return month
    early = now_ist.hour < DUE_HOUR
    if fri >= FIRST_WEEK_END and week["id"] not in have and not (today == fri + timedelta(days=1) and early):
        return week
    if month["id"][6:] >= FIRST_MONTH and month["id"] not in have and not (today.day == 1 and early):
        return month
    return None


# ---------------------------------------------------------------- figures (data sources only)
def _num(x):
    try:
        return float(str(x).replace(",", ""))
    except (TypeError, ValueError):
        return None


def _pct(a, b):
    return None if a is None or not b else round((a - b) / b * 100, 2)


def nse_history(s, name, start, end):
    j = s.get(HIST_URL, params={"indexType": name, "from": start.strftime("%d-%m-%Y"), "to": end.strftime("%d-%m-%Y")},
              timeout=25).json()
    rows = []
    for r in j.get("data", []):
        try:
            d = datetime.strptime(r["EOD_TIMESTAMP"], "%d-%b-%Y").date().isoformat()
        except (KeyError, ValueError):
            continue
        c = _num(r.get("EOD_CLOSE_INDEX_VAL"))
        if c:
            rows.append({"date": d, "close": c, "high": _num(r.get("EOD_HIGH_INDEX_VAL")) or c,
                         "low": _num(r.get("EOD_LOW_INDEX_VAL")) or c})
    return sorted({r["date"]: r for r in rows}.values(), key=lambda r: r["date"])


def _move(rows, start, end):
    """Change from the last close before the period to the last close inside it."""
    before = [r for r in rows if r["date"] < start]
    inside = [r for r in rows if start <= r["date"] <= end]
    if not before or not inside:
        return None
    a, b = before[-1]["close"], inside[-1]["close"]
    return {"from": a, "to": b, "change": round(b - a, 2), "pct": _pct(b, a),
            "high": max(r["high"] for r in inside), "low": min(r["low"] for r in inside), "sessions": len(inside)}


def nse_figures(start, end):
    s = requests.Session()
    s.headers.update(markets.UA)
    try:
        s.get("https://www.nseindia.com", timeout=20)
    except Exception:  # noqa: BLE001  the history service often answers even when the home page does not
        pass
    time.sleep(1)
    a, b = date.fromisoformat(start) - timedelta(days=12), date.fromisoformat(end)
    indices, sectors, path = [], [], []
    for name, hist in INDEX_HIST.items():
        try:
            rows = nse_history(s, hist, a, b)
        except Exception as e:  # noqa: BLE001
            print(f"  FAIL NSE history {hist}: {e.__class__.__name__}")
            continue
        mv = _move(rows, start, end)
        if mv:
            indices.append({"name": name, "source": "NSE", **mv})
        if name == "Nifty 50":
            prev = None
            for r in rows:
                if r["date"] < start:
                    prev = r["close"]
                    continue
                if r["date"] <= end:
                    path.append({"date": r["date"], "close": r["close"], "pct": _pct(r["close"], prev)})
                    prev = r["close"]
        time.sleep(0.4)
    for name, hist in SECTOR_HIST.items():
        try:
            mv = _move(nse_history(s, hist, a, b), start, end)
        except Exception as e:  # noqa: BLE001
            print(f"  FAIL NSE history {hist}: {e.__class__.__name__}")
            mv = None
        if mv:
            sectors.append({"name": name, "pct": mv["pct"]})
        time.sleep(0.4)
    sectors.sort(key=lambda x: x["pct"] or 0, reverse=True)
    print(f"  NSE history: {len(indices)} indices, {len(sectors)} sectors, {len(path)} sessions")
    return indices, sectors, path


def _on_or_before(series, day):
    """series: {iso date: value}. The latest value on or before day."""
    best = None
    for d in sorted(series):
        if d <= day:
            best = series[d]
        else:
            break
    return best


def kept_move(days, name, start, end):
    """A move from the page's own day by day record: last value before the period to the last inside it."""
    series = {d: v[name] for d, v in days.items() if isinstance(v, dict) and v.get(name)}
    before = {d: v for d, v in series.items() if d < start}
    inside = {d: v for d, v in series.items() if start <= d <= end}
    if not before or not inside:
        return None
    a, b = before[max(before)], inside[max(inside)]
    return {"from": a, "to": b, "change": round(b - a, 4), "pct": _pct(b, a)}


def yahoo_move(name, start, end):
    """The move from the last futures close before the period to the last close inside it, from Yahoo."""
    def ts(d):
        return int(datetime(d.year, d.month, d.day, tzinfo=timezone.utc).timestamp())
    a, b = date.fromisoformat(start) - timedelta(days=12), date.fromisoformat(end) + timedelta(days=2)
    r = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{requests.utils.quote(YAHOO_HIST[name])}",
                     params={"period1": ts(a), "period2": ts(b), "interval": "1d"}, headers=markets.YAHOO_UA,
                     timeout=20)
    res = r.json()["chart"]["result"][0]
    off = res["meta"].get("gmtoffset") or 0
    closes = res["indicators"]["quote"][0]["close"]
    series = {datetime.fromtimestamp(t + off, timezone.utc).date().isoformat(): round(c, 2)
              for t, c in zip(res.get("timestamp") or [], closes) if c}
    return kept_move({d: {name: v} for d, v in series.items()}, name, start, end)


def flows_total(flows, start, end):
    out = []
    for who, label in (("FII", "Foreign investors"), ("DII", "Domestic funds")):
        vals = [v[who] for d, v in flows.items() if start <= d <= end and isinstance(v, dict) and v.get(who) is not None]
        if vals:
            out.append({"who": who, "name": label, "net": round(sum(vals), 2), "days": len(vals)})
    return out


def figures(rep, m, days, flows, usd_series):
    start, end = rep["from"], rep["to"]
    indices, sectors, path = nse_figures(start, end)
    sensex = kept_move(days, "Sensex", start, end)
    if not sensex and rep["kind"] == "week":
        q = (m.get("indices") or {}).get("SENSEX") or {}
        if q.get("week_pct") is not None:
            sensex = {"to": q.get("price"), "pct": q["week_pct"], "source": "Moneycontrol, one week"}
    if sensex:
        indices.insert(1, {"name": "Sensex", "source": sensex.pop("source", "BSE close kept by the page"), **sensex})
    prices = []
    usd = None
    if usd_series:
        a = _on_or_before(usd_series, (date.fromisoformat(start) - timedelta(days=1)).isoformat())
        b = _on_or_before(usd_series, end)
        if a and b:
            usd = {"name": "USD/INR", "unit": "₹", "from": round(a, 4), "to": round(b, 4), "change": round(b - a, 4),
                   "pct": _pct(b, a), "source": "ECB reference rate"}
    if usd:
        prices.append(usd)
    for name, unit in (("Gold", "$/oz"), ("Brent crude", "$/bbl")):
        mv, src = kept_move(days, name, start, end), "Business Insider, kept by the page"
        if not mv:
            try:
                mv, src = yahoo_move(name, start, end), "Yahoo Finance, futures close"
                print(f"  {name}: {'from Yahoo Finance' if mv else 'Yahoo Finance had no closes for the period'}")
            except Exception as e:  # noqa: BLE001
                print(f"  FAIL Yahoo history {name}: {e.__class__.__name__} {str(e)[:120]}")
        if mv:
            prices.append({"name": name, "unit": unit, "source": src, **mv})
    return {"indices": indices, "sectors": sectors, "nifty_path": path, "flows": flows_total(flows, start, end),
            "prices": prices}


def figures_text(f):
    out = []
    for q in f["indices"]:
        if q.get("pct") is None:
            continue
        frm = f"{q['from']:,.2f} to " if q.get("from") else ""
        hl = f", range {q['low']:,.2f} to {q['high']:,.2f}" if q.get("high") else ""
        out.append(f"{q['name']}: {frm}{q['to']:,.2f} ({q['pct']:+.2f}%){hl}" if q.get("to") else f"{q['name']}: {q['pct']:+.2f}%")
    if f["nifty_path"]:
        out.append("Nifty 50 day by day: " + "; ".join(f"{p['date']} close {p['close']:,.2f} ({p['pct']:+.2f}%)"
                                                       for p in f["nifty_path"] if p.get("pct") is not None))
    if f["sectors"]:
        out.append("Sector indices over the period: " + ", ".join(f"{s['name']} {s['pct']:+.2f}%" for s in f["sectors"]))
    for fl in f["flows"]:
        out.append(f"{fl['name']} ({fl['who']}) net over {fl['days']} sessions: ₹{fl['net']:,.2f} crore")
    for p in f["prices"]:
        if p.get("pct") is None:
            continue
        out.append(f"{p['name']}: {p['from']:,.2f} to {p['to']:,.2f} ({p['pct']:+.2f}%)")
    return "\n".join(out) or "(no figures available)"


# ---------------------------------------------------------------- material for the AI
def digest_text(d):
    b = d.get("brief") or {}
    when = datetime.fromisoformat(d["generated_at"]).strftime("%a %d %b") if d.get("generated_at") else d.get("date")
    out = [f"--- {when}, {d.get('mode')} briefing", f"Headline: {b.get('headline', '')}", f"Summary: {b.get('summary', '')}"]

    def pts(key, label):
        for p in b.get(key) or []:
            if isinstance(p, dict) and p.get("text"):
                out.append(f"- {label}: {p['text']} {p.get('ids', [])}")
    pts("drivers", "driver")
    for c in b.get("chains") or []:
        if isinstance(c, dict):
            out.append(f"- chain: {c.get('cause')} -> {c.get('effect')}; India: {c.get('india_impact')} {c.get('ids', [])}")
    pts("policy", "policy")
    pts("corporate", "company")
    pts("commodities", "commodity")
    for w in b.get("world") or []:
        for p in (w.get("points") or [])[:3]:
            out.append(f"- world/{w.get('region')}: {p.get('text')} {p.get('ids', [])}")
    pts("watch", "watch")
    return "\n".join(out)


def weekly_text(r):
    x = r.get("report") or {}
    out = [f"--- {r['label']} ({r['span']})", f"Headline: {x.get('headline', '')}", f"Summary: {x.get('summary', '')}"]
    for p in x.get("timeline") or []:
        out.append(f"- {p.get('when')}: {p.get('text')} {p.get('ids', [])}")
    for c in x.get("chains") or []:
        out.append(f"- chain: {c.get('cause')} -> {c.get('effect')}; India: {c.get('india_impact')} {c.get('ids', [])}")
    for t in x.get("themes") or []:
        out.append(f"- theme {t.get('title')}: {t.get('text')} {t.get('ids', [])}")
    for k, label in (("policy", "policy"), ("corporate", "company"), ("world", "world"), ("commodities", "commodity")):
        for p in x.get(k) or []:
            out.append(f"- {label}: {p.get('text')} {p.get('ids', [])}")
    return "\n".join(out)


SYSTEM = """You write the weekly and monthly market report of a personal financial newspaper for an Indian
finance professional who missed the daily news and wants to catch up on what actually happened.

Hard rules:
1. Use ONLY facts found in FIGURES and in the briefings or weekly reports given. No outside knowledge, no
   guessed numbers. If something is not in the material, leave it out.
2. Every point cites one or more story ids that appear in the material, like "ids": ["s1a2b3c4d5"]. A point
   you cannot support with a story id must be dropped.
3. Index levels, % changes, flows and prices must be copied exactly from FIGURES. Never work out a number.
4. Put events in the right order and on the right day. A later briefing that corrects an earlier one wins.
5. No party or election politics, in India or abroad. Wanted: policy, RBI, SEBI, budget, tax, regulation,
   geopolitics (wars, trade, sanctions, diplomacy) and what they mean for markets.
6. Cause and effect must name a real mechanism the material supports, e.g. "US Fed signals higher rates ->
   dollar strengthens -> foreign investors sell Indian shares -> rupee weakens". If one link is standard
   economics rather than reported fact, say "could" or "usually".
7. "next" lists scheduled events and levels named in the material. Do not predict prices.
8. Simple words, short sentences. Use ₹, crore and lakh where the sources do.
Return only JSON."""


def prompt(rep, f_text, material, coverage, slots):
    week = rep["kind"] == "week"
    shape = {
        "headline": "the single most important takeaway of the period, max 16 words",
        "summary": "3-4 sentences: what the period meant for an Indian investor",
        "story": ["3-5 short paragraphs telling how the period unfolded, in order, with the numbers from FIGURES"],
        "timeline": ([{"date": "YYYY-MM-DD, one item per trading day listed below",
                       "text": "1-2 sentences: what moved the market that day and why", "ids": ["story ids"]}]
                     if week else
                     [{"when": "the week's label as given below", "text": "2-3 sentences: what defined that week",
                       "ids": ["story ids"]}]),
        "chains": [{"cause": "...", "effect": "...", "india_impact": "what it meant for Indian markets, rupee, "
                    "sectors or investors", "ids": ["..."]}],
        "themes": [{"title": "short name of a theme that ran through the period", "text": "2-3 sentences",
                    "ids": ["..."]}],
        "policy": [{"text": "government, RBI or SEBI move and why it mattered", "ids": ["..."]}],
        "corporate": [{"text": "biggest company, deal, IPO or results news", "ids": ["..."]}],
        "world": [{"text": "world event that touched Indian markets", "ids": ["..."]}],
        "commodities": [{"text": "gold, crude and other commodities: what moved and why", "ids": ["..."]}],
        "next": [{"text": f"event or level to watch next {'week' if week else 'month'}, with when", "ids": ["..."]}],
    }
    kind = "WEEKLY report (Saturday to Friday)" if week else "MONTHLY report (the calendar month)"
    return f"""This is the {kind}: {rep['label']}, {rep['span']}.
{coverage}
{"Trading days in the period: " + ", ".join(slots) if week else "Weeks in the month: " + "; ".join(slots)}

Counts: timeline one item per {"trading day" if week else "week"}, chains 3-5, themes 3-5, policy 2-5,
corporate 3-6, world 3-6, commodities 2-4, next 3-6.

Return JSON in exactly this shape:
{json.dumps(shape, ensure_ascii=False, indent=1)}

=== FIGURES (exact numbers from NSE, Moneycontrol, ECB and the page's own price record) ===
{f_text}

=== MATERIAL ===
{material}
"""


def _keep(points, valid, key="text"):
    out = []
    for p in points or []:
        if not isinstance(p, dict) or not p.get(key):
            continue
        ids = [i for i in p.get("ids", []) if isinstance(i, str) and i in valid]
        if ids:
            out.append({**p, "ids": ids})
    return out


def clean(raw, valid, rep, path):
    raw = raw if isinstance(raw, dict) else {}
    x = {"headline": str(raw.get("headline", "")).strip(), "summary": str(raw.get("summary", "")).strip(),
         "story": [str(p) for p in raw.get("story") or [] if p][:6]}
    tl = []
    day_pct = {p["date"]: p.get("pct") for p in path}
    for p in raw.get("timeline") or []:
        if not isinstance(p, dict) or not p.get("text"):
            continue
        ids = [i for i in p.get("ids", []) if i in valid]
        item = {"text": str(p["text"]), "ids": ids}
        if rep["kind"] == "week":
            d = str(p.get("date", ""))[:10]
            item["date"] = d
            item["when"] = datetime.fromisoformat(d).strftime("%a %d %b") if len(d) == 10 else str(p.get("when", ""))
            if d in day_pct:
                item["nifty_pct"] = day_pct[d]   # from NSE, never from the AI
        else:
            item["when"] = str(p.get("when", ""))
        tl.append(item)
    x["timeline"] = tl
    x["chains"] = _keep(raw.get("chains"), valid, "cause")
    x["themes"] = _keep(raw.get("themes"), valid)
    for k in ("policy", "corporate", "world", "commodities", "next"):
        x[k] = _keep(raw.get(k), valid)
    return x


class NoMaterial(Exception):
    """No briefing or weekly report covers the period: nothing to write, and nothing spent."""


def make(rep, now, m, digests, weeklies, days, flows, usd_series):
    """digests: briefing digests (any dates); weeklies: weekly report files (for a month)."""
    print(f"Report ({rep['label']}, {rep['span']}):")
    start, end = rep["from"], rep["to"]
    stories, parts = {}, []
    if rep["kind"] == "week":
        mine = [d for d in digests if start <= d.get("date", "") <= end]
        if not mine:
            raise NoMaterial("no briefings for this week")
        f = figures(rep, m, days, flows, usd_series)
        slots = [p["date"] for p in f["nifty_path"]] or sorted({d["date"] for d in mine if d.get("date")})
        covered_by_weeks = set()
    else:
        mine_w = sorted([w for w in weeklies if start <= w["to"] <= end], key=lambda w: w["to"])
        covered_by_weeks = {(w["from"], w["to"]) for w in mine_w}
        for w in mine_w:
            parts.append(weekly_text(w))
            stories.update(w.get("stories") or {})
        def covered(day):
            return any(a <= day <= b for a, b in covered_by_weeks)
        mine = [d for d in digests if start <= d.get("date", "") <= end and not covered(d["date"])]
        slots = [f"{w['label']} ({w['span']})" for w in mine_w]
        if mine:
            slots.append(f"the days after {mine_w[-1]['span'].split(' to ')[-1] if mine_w else 'the start'}, from the briefings")
        if not mine and not mine_w:
            raise NoMaterial("no briefings or weekly reports for this month")
        f = figures(rep, m, days, flows, usd_series)
    # NSE sometimes refuses a GitHub server for a whole run. A report without its index figures is not
    # written (no Gemini call is made): the next run, 30 minutes on, tries again. Only once the period is
    # more than three days past is it written without them, so a report is never lost.
    if not (f["nifty_path"] if rep["kind"] == "week" else f["indices"]):
        today = (now + timedelta(hours=5, minutes=30)).date()
        if today <= date.fromisoformat(end) + timedelta(days=3):
            raise NoMaterial("NSE gave no index figures this run; the next run tries again")
        print("  NSE gave no index figures; written without them, as the period ended more than three days ago")
    mine.sort(key=lambda d: d.get("generated_at", ""))
    if mine:
        parts.append("=== BRIEFINGS ===" if rep["kind"] == "week" else "=== BRIEFINGS NOT COVERED BY A WEEKLY REPORT ===")
        parts += [digest_text(d) for d in mine]
    for d in mine:
        stories.update(d.get("stories") or {})
    have = sorted({d["date"] for d in mine} | {x for w in covered_by_weeks for x in w})
    coverage = (f"The material covers {have[0]} to {have[-1]}." if have else "")
    if have and have[0] > start:
        coverage += f" Nothing before {have[0]} is in the material: say so once, briefly, instead of guessing."
    valid = set(stories)
    print(f"  material: {len(mine)} briefings, {len(covered_by_weeks)} weekly reports, {len(valid)} stories")
    raw, model = ai.ask(prompt(rep, figures_text(f), "\n\n".join(parts), coverage, slots), SYSTEM,
                        models=S.BRIEF_MODELS)
    x = clean(raw, valid, rep, f["nifty_path"])
    cited = set()
    for k in ("timeline", "chains", "themes", "policy", "corporate", "world", "commodities", "next"):
        for p in x[k]:
            cited.update(p["ids"])
    keep = {i: {k: stories[i].get(k) for k in ("title", "link", "source", "published")} for i in cited if i in stories}
    print(f"  written by {model}: {len(x['timeline'])} timeline items, {len(x['chains'])} chains, "
          f"{len(x['themes'])} themes, {len(keep)} sources")
    return {**rep, "generated_at": now.isoformat(), "model": model, "figures": f, "report": x, "stories": keep}


# ---------------------------------------------------------------- keeping
def keep_list(index, today):
    """Weekly reports of this month and the last one; monthly reports for twelve months."""
    first = today.replace(day=1)
    prev_first = (first - timedelta(days=1)).replace(day=1).isoformat()
    year_ago = date(today.year - 1, today.month, 1).isoformat()
    return [r for r in index if (r["kind"] == "week" and r["to"] >= prev_first) or
            (r["kind"] == "month" and r["from"] >= year_ago)]
