"""Build the news page data.

Run:  python scripts/build.py                 (hourly: news + markets, AI briefing when due)
      python scripts/build.py --briefing morning   (force a morning briefing)
      python scripts/build.py --briefing none      (never call the AI)

Writes:
  site/data/latest.json                 everything the page shows
  site/data/briefings/<date>-am|pm.json the AI briefings: today, yesterday and the day before only
  site/data/briefings/index.json        list of those briefings for the briefing menu
  site/data/reports/<id>.json           weekly and monthly reports, and index.json listing them
  state/digests/<date>-am|pm.json       short copies of each briefing for the reports (40 days, not on the page)
  state/market_days.json, flows.json    prices and FII/DII figures kept day by day for the reports
  state/telegram.json                   Telegram link and what was already sent (only with TELEGRAM_BOT_TOKEN)
"""
import argparse
import concurrent.futures as cf
import json
import math
import os
import re
import sys
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path

import requests
import trafilatura

sys.path.insert(0, str(Path(__file__).parent))
import ai  # noqa: E402
import calendar_events  # noqa: E402
import feeds  # noqa: E402
import fx  # noqa: E402
import lock  # noqa: E402
import markets  # noqa: E402
import reports  # noqa: E402
import sources as S  # noqa: E402
import telegram  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "site" / "data"
BRIEF_DIR = DATA / "briefings"
TRIES_FILE = ROOT / "state" / "ai_tries.json"
REPORT_DIR = DATA / "reports"
DIGEST_DIR = ROOT / "state" / "digests"
DAYS_FILE = ROOT / "state" / "market_days.json"
FLOWS_FILE = ROOT / "state" / "flows.json"
DIGEST_DAYS = 40      # a month's report needs the briefings after its last weekly report
RECORD_DAYS = 70
# A briefing slot (one morning or one evening) gets at most this many tries that use Gemini tokens
# and still end without a saved briefing. Then it waits for the next slot, so a fault nobody is
# around to fix cannot burn the free quota every 25 minutes. Tries where every model is only busy
# use no tokens and are not limited.
MAX_SPENT_TRIES = 2
# Briefings kept: today, yesterday and the day before (India time), morning and evening, so at most 6.
# Older ones are deleted on every run. The newest briefing always stays, so the page is never empty.
KEEP_DAYS = 3
IST = timezone(timedelta(hours=5, minutes=30))
SECTION_TITLES = {s["id"]: s["title"] for s in S.SECTIONS}


def load_json(path, default):
    try:
        return lock.unseal(json.loads(Path(path).read_text()))
    except (FileNotFoundError, json.JSONDecodeError):
        return default
    except Exception as e:  # noqa: BLE001  (wrong password for an old file)
        print(f"  could not unlock {Path(path).name}: {e.__class__.__name__}")
        return default


def save_json(path, obj):
    """Every data file is encrypted with the site password (see lock.py)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(lock.seal(obj), ensure_ascii=False, separators=(",", ":")))


def lock_old_files():
    """Encrypt files saved before the password was set, and re-lock older ones with today's
    salt and rounds (and the trimmed password), so the browser needs one key for everything."""
    if not lock.password():
        return
    files = (list(BRIEF_DIR.glob("*.json")) + list(REPORT_DIR.glob("*.json")) + list((ROOT / "state").glob("*.json"))
             + list(DIGEST_DIR.glob("*.json")))
    n = 0
    for f in files:
        try:
            raw = json.loads(f.read_text())
        except json.JSONDecodeError:
            continue
        if not lock.is_locked(raw):
            save_json(f, raw)
            n += 1
        elif not lock.is_current(raw):
            try:
                save_json(f, lock.unseal(raw))
                n += 1
            except Exception:  # noqa: BLE001
                print(f"  {f.name} is locked with a different password; left as it is")
    if n:
        print(f"  re-locked {n} older files with the current key")


def save_tries(tries):
    """The last six briefing slots and the last four reports, so one kind never pushes out the other."""
    slots = sorted(k for k in tries if k[:1].isdigit())[-6:]
    # a report is tried right after its period ends: week-YYYY-MM-DD ends that day, month-YYYY-MM on the last
    reps = sorted((k for k in tries if not k[:1].isdigit()),
                  key=lambda k: k.split("-", 1)[1] + ("-31" if k.startswith("month") else ""))[-4:]
    save_json(TRIES_FILE, {k: tries[k] for k in slots + reps})


def site_url():
    if os.environ.get("SITE_URL"):
        return os.environ["SITE_URL"]
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    if "/" in repo:
        owner, name = repo.split("/", 1)
        return f"https://{owner.lower()}.github.io/{name}/"
    return ""


def previous_latest(url):
    """The data currently on the site, to fall back on when a source fails this run."""
    if not url:
        return {}
    try:
        return lock.unseal(requests.get(url + "data/latest.json", timeout=20).json()) or {}
    except Exception as e:  # noqa: BLE001
        print(f"  previous data unavailable: {e.__class__.__name__}")
        return {}


def _title_key(title):
    return " ".join(re.findall(r"[a-z0-9]+", (title or "").lower()))


def carry_forward(by_section, prev, now):
    """Keep today's and yesterday's stories from the last run that have since dropped out of the feeds.
    Busy feeds only list their newest items, so without this a story from yesterday morning could
    vanish from the Yesterday section by the evening. Scores fade with the time since the last run,
    on the same 10 hour curve feeds.py uses, so old and new stories rank together fairly."""
    if not prev or not prev.get("sections"):
        return by_section, 0
    try:
        elapsed = max(0.0, (now - datetime.fromisoformat(prev["generated_at"])).total_seconds() / 3600)
    except (KeyError, TypeError, ValueError):
        elapsed = 0.5
    fade = math.exp(-elapsed / 10)
    have_ids = {st["id"] for lst in by_section.values() for st in lst}
    have_titles = {_title_key(st["title"]) for lst in by_section.values() for st in lst}
    added = 0
    for sec in prev["sections"]:
        sid = sec.get("id")
        if sid not in by_section:
            continue
        for st in sec.get("stories") or []:
            if not st.get("id") or not st.get("published") or st["id"] in have_ids or _title_key(st.get("title")) in have_titles:
                continue
            st = {k: v for k, v in st.items() if k != "explainer"}  # explainers attach again below
            st["score"] = round((st.get("score") or 0) * fade, 4)
            by_section[sid].append(st)
            have_ids.add(st["id"])
            have_titles.add(_title_key(st["title"]))
            added += 1
        by_section[sid] = feeds.cap_per_day(by_section[sid], now)
    return by_section, added


HOT_CAPS = {"sports": 1, "entertainment": 1, "tech": 2, "india": 1, "startups": 2}
HOT_WEIGHT = {"markets": 1.0, "economy": 1.0, "companies": 0.95, "world": 1.0, "global": 0.95, "commodities": 0.9,
              "startups": 0.8, "india": 0.6, "tech": 0.6, "sports": 0.45, "entertainment": 0.35}


HOT_COMMON = set("crore lakh net profit loss posts shares share stock stocks market markets billion million "
                 "percent quarter year week 000 report says amid".split())


def _same_story(a, b):
    """Looser duplicate check for the ticker: shared names or figures."""
    common = a & b
    strong = [w for w in common if len(w) >= 6 or w.isdigit()]
    return len(common) >= 3 or (len(common) >= 2 and strong)


def hot_news(by_section, now, n=16):
    """The day's hottest stories for the moving ticker: high score, recent, a mix of sections."""
    pool, seen = [], set()
    for sec, lst in by_section.items():
        for st in lst[:12]:
            age = (now - datetime.fromisoformat(st["published"])).total_seconds() / 3600
            if st["id"] not in seen and age <= 18:
                seen.add(st["id"])
                pool.append((st["score"] * HOT_WEIGHT.get(sec, 0.5), sec, st))
    pool.sort(key=lambda x: x[0], reverse=True)
    out, toks, per = [], [], {}
    for _, sec, st in pool:
        if per.get(sec, 0) >= HOT_CAPS.get(sec, 3):
            continue
        tk = feeds.tokens(st["title"]) - HOT_COMMON
        if any(_same_story(tk, t) for t in toks):
            continue
        out.append(st["id"])
        toks.append(tk)
        per[sec] = per.get(sec, 0) + 1
        if len(out) >= n:
            break
    return out


# ---------------------------------------------------------------- when to brief
def decide_mode(arg, ist, index):
    if arg in ("morning", "evening"):
        return arg
    if arg == "none":
        return None
    have = {b["file"] for b in index}
    date = ist.strftime("%Y-%m-%d")
    hm = (ist.hour, ist.minute)
    if hm >= S.EVENING_AFTER and f"{date}-pm.json" not in have:
        return "evening"
    if S.MORNING_AFTER <= hm < S.EVENING_AFTER and f"{date}-am.json" not in have:
        return "morning"
    return None


# ---------------------------------------------------------------- text for the AI
def fmt_q(q, unit=""):
    if not q:
        return "n/a"
    ch = "" if q.get("change") is None else f" {q['change']:+,.2f}"
    pc = "" if q.get("pct") is None else f" ({q['pct']:+.2f}%)"
    wk = "" if q.get("week_pct") is None else f", 1 week {q['week_pct']:+.2f}%"
    return f"{q['price']:,.2f}{unit}{ch}{pc}{wk}"


def market_text(m):
    L = []
    st = m.get("status") or {}
    L.append(f"NSE status: {st.get('message', 'unknown')}; last session data time: {st.get('trade_date') or m.get('nse_timestamp')}")
    for k, q in m.get("indices", {}).items():
        extra = ""
        if k == "NIFTY 50" and q.get("advances") is not None:
            extra = f"; Nifty 50 stocks up {int(q['advances'])}, down {int(q['declines'])}; day range {q.get('low')} - {q.get('high')}"
        L.append(f"{q['name']}: {fmt_q(q)}{extra}")
    if m.get("sectors"):
        L.append("Sector indices (last session % change): " + ", ".join(f"{s['name']} {s['pct']:+.2f}%" for s in m["sectors"]))
    for f in m.get("flows", []):
        L.append(f"{f['who']} on {f['date']}: bought ₹{f['buy']:,.0f} cr, sold ₹{f['sell']:,.0f} cr, net ₹{f['net']:+,.0f} cr")
    for g in m.get("global", []):
        L.append(f"{g['name']} ({g.get('region')}, {g.get('state', '')}): {fmt_q(g)}")
    for c in m.get("commodities", []):
        L.append(f"{c['name']} ({c.get('unit', '')}): {fmt_q(c)}")
    return "\n".join(L)


def ist_str(iso):
    return datetime.fromisoformat(iso).astimezone(IST).strftime("%a %d %b %H:%M")


AI_SECTION_LIMITS = {"markets": 30, "economy": 25, "companies": 25, "startups": 15, "world": 35, "global": 22,
                     "commodities": 18, "india": 12, "tech": 10, "sports": 0, "entertainment": 0}


def stories_text(by_section):
    lines, seen = [], set()
    for sec, limit in AI_SECTION_LIMITS.items():
        for st in by_section.get(sec, [])[:limit]:
            if st["id"] in seen:
                continue
            seen.add(st["id"])
            src = st["source"] + (f" +{len(st['sources']) - 1} more" if len(st["sources"]) > 1 else "")
            lines.append(f"{st['id']} | {sec} | {src} | {ist_str(st['published'])} | {st['title']} — {st['summary'][:230]}")
    return "\n".join(lines), seen


def previous_text(prev):
    if not prev:
        return "(none)"
    b = prev["brief"]
    out = [f"Written {ist_str(prev['generated_at'])} IST ({prev['mode']}). Headline: {b.get('headline', '')}"]
    for c in b.get("chains", [])[:5]:
        out.append(f"- chain: {c.get('cause')} -> {c.get('effect')}")
    for k in ("drivers", "watch", "policy", "commodities"):
        for p in b.get(k, [])[:4]:
            out.append(f"- {k}: {p.get('text')}")
    for w in b.get("world", [])[:8]:
        for p in w.get("points", [])[:2]:
            out.append(f"- world/{w.get('region')}: {p.get('text')}")
    return "\n".join(out)


# ---------------------------------------------------------------- article text
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}


def article_text(story):
    """Full text from the first non-paywalled outlet that covered the story."""
    for src in story["sources"]:
        if src["source"] in S.PAYWALLED:
            continue
        try:
            html = requests.get(src["link"], headers=UA, timeout=20).text
            txt = trafilatura.extract(html, include_comments=False, include_tables=False) or ""
        except Exception:  # noqa: BLE001
            continue
        words = txt.split()
        if len(words) >= 150:
            return " ".join(words[:1100]), True, src["source"]
    return story["summary"], False, story["source"]


# ---------------------------------------------------------------- validation
def keep_valid(points, valid):
    out = []
    for p in points or []:
        if not isinstance(p, dict):
            continue
        ids = [i for i in p.get("ids", []) if i in valid]
        if ids:
            p["ids"] = ids
            out.append(p)
    return out


def clean_brief(b, valid):
    b = b if isinstance(b, dict) else {}
    clean = {"headline": str(b.get("headline", "")).strip(), "summary": str(b.get("summary", "")).strip()}
    mk = b.get("market") if isinstance(b.get("market"), dict) else {}
    clean["market"] = {"title": str(mk.get("title", "")), "paragraphs": [str(p) for p in mk.get("paragraphs", []) if p][:5]}
    for k in ("drivers", "chains", "watch", "policy", "corporate", "commodities", "followups"):
        clean[k] = keep_valid(b.get(k), valid)
    world = []
    for w in b.get("world") or []:
        pts = keep_valid(w.get("points"), valid) if isinstance(w, dict) else []
        if pts:
            world.append({"region": str(w.get("region", "Global")), "points": pts})
    clean["world"] = world
    picks = {}
    for sec, ids in (b.get("picks") if isinstance(b.get("picks"), dict) else {}).items():
        if sec in SECTION_TITLES and isinstance(ids, list):
            picks[sec] = [i for i in ids if i in valid]
    clean["picks"] = picks
    cal = []
    for it in b.get("calendar") or []:
        if isinstance(it, dict) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(it.get("date", ""))):
            ids = [i for i in it.get("ids", []) if i in valid]
            if ids:
                cal.append({"date": it["date"], "time": str(it.get("time") or ""), "title": str(it.get("title", "")), "ids": ids})
    clean["calendar"] = cal[:12]
    return clean


# ---------------------------------------------------------------- briefing
def prune_briefings(index, today):
    """Drop briefings older than the day before yesterday, from the list and from the disk."""
    first = (today - timedelta(days=KEEP_DAYS - 1)).isoformat()
    newest = index[0]["file"] if index else None
    keep = [x for x in index if x["date"] >= first or x["file"] == newest]
    gone = []
    for f in sorted(BRIEF_DIR.glob("*.json")):
        m = re.fullmatch(r"(\d{4}-\d{2}-\d{2})-(am|pm)\.json", f.name)
        if m and m.group(1) < first and f.name != newest:
            f.unlink()
            gone.append(f.name)
    if len(keep) != len(index):
        save_json(BRIEF_DIR / "index.json", keep)
    if gone:
        print(f"Old briefings removed (only {first} onwards are kept): {', '.join(gone)}")
    return keep


# ---------------------------------------------------------------- material kept for the reports
def _digest(b):
    return {"mode": b.get("mode"), "date": b.get("date"), "generated_at": b.get("generated_at"),
            "brief": b.get("brief") or {},
            "stories": {i: {k: s.get(k) for k in ("title", "link", "source", "published")}
                        for i, s in (b.get("stories") or {}).items()},
            "flows": (b.get("market_snapshot") or {}).get("flows") or []}


def keep_digests(today):
    """A short copy of every briefing (no explainers) for the weekly and monthly reports."""
    made = 0
    for f in sorted(BRIEF_DIR.glob("*-[ap]m.json")):
        out = DIGEST_DIR / f.name
        if not out.exists():
            b = load_json(f, None)
            if b and b.get("brief"):
                save_json(out, _digest(b))
                made += 1
    first = (today - timedelta(days=DIGEST_DAYS)).isoformat()
    for f in sorted(DIGEST_DIR.glob("*-[ap]m.json")):
        if f.name[:10] < first:
            f.unlink()
            continue
        d = load_json(f, None)
        if d and "explainers" in d:          # a full briefing put here by hand: keep only what the reports use
            save_json(f, _digest(d))
            made += 1
    if made:
        print(f"  {made} briefing digests kept for the weekly and monthly reports")


def load_digests():
    return [d for d in (load_json(f, None) for f in sorted(DIGEST_DIR.glob("*-[ap]m.json"))) if d and d.get("brief")]


def record_day(ist, m, digests=()):
    """Closing prices and FII/DII figures, day by day, for the reports. The last run of a day wins."""
    first = (ist.date() - timedelta(days=RECORD_DAYS)).isoformat()
    old_days = load_json(DAYS_FILE, {})
    days = {d: v for d, v in sorted(old_days.items()) if d >= first}
    rec = {}
    sx = (m.get("indices") or {}).get("SENSEX") or {}
    if sx.get("price"):
        rec["Sensex"] = sx["price"]
    for q in m.get("commodities") or []:
        if q.get("name") in ("Gold", "Brent crude", "USD/INR") and q.get("price"):
            rec[q["name"]] = q["price"]
    # Written at most twice a day, so the record does not make a commit on every run: once after the
    # 3:30 pm close (Sensex), and once more after 11 pm (gold, crude and the rupee trade on into the night).
    key, hm, cur = ist.strftime("%Y-%m-%d"), ist.strftime("%H:%M"), days.get(ist.strftime("%Y-%m-%d"))
    if rec and hm >= "16:00" and (not cur or (cur.get("at", "") < "23:00" <= hm)):
        days[key] = {**(cur or {}), **rec, "at": hm}
    if days != old_days:
        save_json(DAYS_FILE, days)

    old_flows = load_json(FLOWS_FILE, {})
    flows = {d: dict(v) for d, v in old_flows.items()}
    # briefings saved before this record existed fill gaps only; today's figures from NSE win
    rows = [(f, False) for d in digests for f in d.get("flows") or []] + [(f, True) for f in m.get("flows") or []]
    for f, live in rows:
        try:
            day = datetime.strptime(str(f.get("date")), "%d-%b-%Y").date().isoformat()
        except ValueError:
            continue
        who = "DII" if str(f.get("who", "")).upper().startswith("DII") else "FII"
        if f.get("net") is not None and (live or who not in flows.get(day, {})):
            flows.setdefault(day, {})[who] = f["net"]
    flows = {d: v for d, v in sorted(flows.items()) if d >= first}
    if flows != old_flows:
        save_json(FLOWS_FILE, flows)
    return days, flows


def earlier_explainers(index, n=3):
    """Explainers from the last few briefings, newest last so it wins."""
    out = {}
    for entry in reversed(index[:n]):
        out.update(load_json(BRIEF_DIR / entry["file"], {}).get("explainers", {}))
    return out


def make_briefing(mode, ist, m, by_section, prev, earlier=None):
    print(f"AI briefing ({mode}):")
    s_text, valid = stories_text(by_section)
    spec = {s["id"]: f"up to {s['explain']} story ids" for s in S.SECTIONS if s["explain"]}
    prompt = ai.brief_prompt(mode, ist, market_text(m), s_text, previous_text(prev), spec)
    raw, model = ai.ask(prompt, ai.BRIEF_SYSTEM, models=S.BRIEF_MODELS)
    brief = clean_brief(raw, valid)

    lookup = {}
    for sec, lst in by_section.items():
        for st in lst:
            lookup.setdefault(st["id"], st)

    # pick stories to explain: AI picks first, then fill with top-ranked ones
    chosen = []
    for sec in S.SECTIONS:
        want = sec["explain"]
        if not want:
            continue
        ids = [i for i in brief["picks"].get(sec["id"], []) if i in lookup]
        ids += [st["id"] for st in by_section.get(sec["id"], []) if st["id"] not in ids]
        taken = 0
        for i in ids:
            if taken >= want:
                break
            if i in chosen or all(x["source"] in S.PAYWALLED for x in lookup[i]["sources"]):
                continue
            chosen.append(i)
            taken += 1
    # a story explained in one of the last briefings keeps that explainer: no second AI call for it
    earlier = earlier or {}
    explainers = {i: earlier[i] for i in chosen if i in earlier}
    fresh = [i for i in chosen if i not in explainers]
    print(f"  {len(explainers)} of {len(chosen)} stories already explained in an earlier briefing, reused")
    print(f"  fetching full text of {len(fresh)} articles")
    with cf.ThreadPoolExecutor(8) as ex:
        texts = dict(zip(fresh, ex.map(lambda i: article_text(lookup[i]), fresh)))
    full = sum(1 for t in texts.values() if t[1])
    print(f"  got full text for {full}/{len(fresh)}")

    reused = len(explainers)
    explain_models = set()
    batch_size = 12
    batches = []
    for n in range(0, len(fresh), batch_size):
        batch = []
        for i in fresh[n:n + batch_size]:
            txt, is_full, src = texts[i]
            st = lookup[i]
            batch.append({"id": i, "title": st["title"], "src": src, "time": ist_str(st["published"]),
                          "section": SECTION_TITLES[st["section"]], "text": txt, "full": is_full})
        batches.append(batch)

    def explain(batch, models):
        out, used = ai.ask(ai.explain_prompt(batch), ai.EXPLAIN_SYSTEM, max_tokens=24000, models=models)
        explain_models.add(used)
        for e in out.get("explainers", []):
            if isinstance(e, dict) and e.get("id") in texts:
                explainers[e["id"]] = {
                    "what": [str(p) for p in e.get("what", []) if p][:4],
                    "why": str(e.get("why", "")), "impact": str(e.get("impact", "")),
                    "numbers": [str(x) for x in e.get("numbers", []) if x][:4],
                    "from": "full article" if texts[e["id"]][1] else "summary only",
                    "via": texts[e["id"]][2],
                }

    failed = []
    for batch in batches:
        try:
            explain(batch, S.EXPLAIN_MODELS)
        except ai.AIError as err:
            print("  explainer batch failed:", err)
            failed.append(batch)
    # Busy spells are short: one more try for a failed batch a minute later, on Flash Lite only
    # (500 a day), so a busy moment does not leave a dozen stories without an explainer.
    if failed:
        print(f"  trying {len(failed)} failed explainer batch(es) again in 60s")
        time.sleep(60)
        for batch in failed:
            try:
                explain(batch, S.EXPLAIN_MODELS[:1])
            except ai.AIError as err:
                print("  explainer batch failed again, those stories go without:", err)
    print(f"  {len(explainers) - reused} explainers written, {reused} reused")

    cited = set(explainers)
    for k in ("drivers", "chains", "watch", "policy", "corporate", "commodities", "followups", "calendar"):
        for p in brief[k]:
            cited.update(p["ids"])
    for w in brief["world"]:
        for p in w["points"]:
            cited.update(p["ids"])
    stories = {i: {k: lookup[i][k] for k in ("title", "link", "source", "published", "section", "sources")}
               for i in cited if i in lookup}
    return {
        "mode": mode, "date": ist.strftime("%Y-%m-%d"), "generated_at": datetime.now(timezone.utc).isoformat(),
        "model": model, "explainer_models": sorted(explain_models),
        "brief": brief, "explainers": explainers, "stories": stories,
        "market_snapshot": {"indices": m.get("indices"), "flows": m.get("flows"), "status": m.get("status"),
                            "sectors": m.get("sectors")},
    }


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--briefing", default="auto", choices=["auto", "morning", "evening", "none"])
    ap.add_argument("--report", default="auto", choices=["auto", "week", "month", "none"])
    args = ap.parse_args()

    now = datetime.now(timezone.utc)
    ist = now.astimezone(IST)
    print(f"Run at {ist:%Y-%m-%d %H:%M} IST")
    if os.environ.get("REQUIRE_PASSWORD") and not lock.password():
        sys.exit("SITE_PASSWORD secret is missing. Add it in GitHub: Settings > Secrets and variables > "
                 "Actions > New repository secret. The site is not published without it, so it stays private.")
    print("Data will be " + ("encrypted with the site password" if lock.password() else "UNENCRYPTED (no SITE_PASSWORD)"))
    lock_old_files()

    url = site_url()
    prev_site = previous_latest(url)
    m = markets.fetch_all()
    by_section, health, dropped = feeds.fetch_all(now)
    by_section, carried = carry_forward(by_section, prev_site, now)
    print(f"  {carried} stories from today and yesterday kept from the last run")
    # The AI reads only the last 36 hours, exactly as before the page kept a whole Yesterday.
    recent = {sid: [st for st in lst if (now - datetime.fromisoformat(st["published"])).total_seconds() <= 36 * 3600]
              for sid, lst in by_section.items()}
    usd_q = next((c for c in m.get("commodities", []) if c.get("name") == "USD/INR"), None)
    try:
        rates = fx.fetch_all(usd_q, ist.date())
    except Exception as e:  # noqa: BLE001
        print("Currencies failed:", e.__class__.__name__)
        rates = []
    if not rates:
        rates = prev_site.get("fx") or []
    try:
        cal = calendar_events.fetch_all(ist.date())
    except Exception as e:  # noqa: BLE001
        print("Calendar failed:", e.__class__.__name__)
        cal = []
    # Forex Factory limits how often it can be asked: keep last run's global events if it said no
    if not any(e["source"] == "Forex Factory" for e in cal):
        kept = [e for e in prev_site.get("calendar") or [] if e.get("source") == "Forex Factory" and e["date"] >= ist.date().isoformat()]
        if kept:
            print(f"  kept {len(kept)} global events from the last run")
            have = {(e["date"], e["title"]) for e in kept}
            cal = [e for e in cal if (e["date"], e["title"]) not in have] + kept

    index = load_json(BRIEF_DIR / "index.json", [])
    mode = decide_mode(args.briefing, ist, index)
    slot = f"{ist:%Y-%m-%d}-{'am' if mode == 'morning' else 'pm'}"
    tries = load_json(TRIES_FILE, {})
    spent_tries = tries.get(slot, {}).get("spent", 0)
    if mode and args.briefing == "auto" and spent_tries >= MAX_SPENT_TRIES:
        print(f"Briefing {slot} skipped: {spent_tries} tries already used Gemini tokens without a usable "
              f"briefing. The next briefing slot tries again; Run workflow with a briefing choice forces one.")
    elif mode and os.environ.get("GEMINI_API_KEY"):
        prev = load_json(BRIEF_DIR / index[0]["file"], None) if index else None
        try:
            b = make_briefing(mode, ist, m, recent, prev, earlier_explainers(index))
            fname = f"{b['date']}-{'am' if mode == 'morning' else 'pm'}.json"
            save_json(BRIEF_DIR / fname, b)
            index = [x for x in index if x["file"] != fname]
            index.insert(0, {"file": fname, "date": b["date"], "mode": mode, "headline": b["brief"]["headline"],
                             "generated_at": b["generated_at"]})
            index.sort(key=lambda x: x["generated_at"], reverse=True)
            save_json(BRIEF_DIR / "index.json", index)
            print(f"  saved {fname}")
        except Exception as err:  # noqa: BLE001  any fault: keep the last briefing, finish the run
            kind = "" if isinstance(err, ai.AIError) else f"{err.__class__.__name__}: "
            print(f"AI briefing failed, keeping the last one: {kind}{err}"[:1500])
            rec = tries.setdefault(slot, {"spent": 0, "free": 0})
            rec["spent" if ai.USAGE["calls"] else "free"] += 1
            save_tries(tries)
            print(f"  tries for {slot} that used tokens: {rec['spent']} of {MAX_SPENT_TRIES}")
        u = ai.USAGE
        print(f"Gemini use this run: {u['calls']} answers, {u['in']} in / {u['out']} out / "
              f"{u['thinking']} thinking tokens")
    elif mode:
        print("Briefing due but GEMINI_API_KEY is not set; skipping AI.")

    keep_digests(ist.date())
    index = prune_briefings(index, ist.date())
    rep_index = make_report(args.report, now, ist, m, tried_briefing=bool(mode and os.environ.get("GEMINI_API_KEY")))

    # explainers from today's briefings (and the latest one) attach to stories
    explainers = {}
    latest_brief = None
    for entry in reversed(index[:3]):
        b = load_json(BRIEF_DIR / entry["file"], {})
        explainers.update(b.get("explainers", {}))
        latest_brief = b or latest_brief
    if latest_brief:
        cal += calendar_events.from_briefing((latest_brief.get("brief") or {}).get("calendar"), ist.date())
    cal.sort(key=lambda e: (e["date"], e.get("time") or "99:99", e["kind"] != "holiday", e["title"]))

    tg = telegram_run(now, ist, m, rates, cal, index, url)
    sections = []
    for s in S.SECTIONS:
        lst = []
        for st in by_section.get(s["id"], []):
            st = dict(st)
            if st["id"] in explainers:
                st["explainer"] = explainers[st["id"]]
            lst.append(st)
        sections.append({"id": s["id"], "title": s["title"], "stories": lst})

    latest = {
        "generated_at": now.isoformat(),
        "markets": {k: v for k, v in m.items() if k != "breadth"},
        "sections": sections,
        "hot": hot_news(by_section, now),
        "latest_briefing": index[0]["file"] if index else None,
        "briefings": index,
        "reports": rep_index,
        "politics_hidden": dropped,
        "fx": rates,
        "calendar": cal,
        "telegram": tg,
        "feeds": {"ok": sum(1 for h in health.values() if h["ok"]), "total": len(health),
                  "failed": [k for k, h in health.items() if not h["ok"]]},
    }
    save_json(DATA / "latest.json", latest)
    print(f"Wrote {DATA / 'latest.json'} ({(DATA / 'latest.json').stat().st_size // 1024} KB)")


# ---------------------------------------------------------------- weekly and monthly reports
def make_report(arg, now, ist, m, tried_briefing):
    """Write the weekly or monthly report when one is due, and keep the list of reports short."""
    digests = load_digests()
    days, flows = record_day(ist, m, digests)
    index = load_json(REPORT_DIR / "index.json", [])
    rep = None if arg == "none" else reports.due(ist, {r["id"] for r in index}, None if arg == "auto" else arg)
    if rep and tried_briefing and arg == "auto":
        print(f"Report {rep['id']} is due; it waits for the next run, as this one wrote a briefing")
        rep = None
    tries = load_json(TRIES_FILE, {})
    if rep and arg == "auto" and tries.get(rep["id"], {}).get("spent", 0) >= MAX_SPENT_TRIES:
        print(f"Report {rep['id']} skipped: {MAX_SPENT_TRIES} tries already used Gemini tokens without a usable report.")
        rep = None
    if rep and not os.environ.get("GEMINI_API_KEY"):
        print(f"Report {rep['id']} is due but GEMINI_API_KEY is not set; skipping AI.")
        rep = None
    saved = False
    if rep:
        before = dict(ai.USAGE)
        try:
            usd = {}
            try:
                usd = dict(fx.ecb_history(ist.date()).get("USD") or [])
            except Exception as e:  # noqa: BLE001
                print("  ECB history failed:", e.__class__.__name__)
            weeklies = [w for w in (load_json(REPORT_DIR / r["file"], None) for r in index if r["kind"] == "week") if w]
            r = reports.make(rep, now, m, digests, weeklies, days, flows, usd)
            fname = f"{rep['id']}.json"
            save_json(REPORT_DIR / fname, r)
            index = [x for x in index if x["id"] != rep["id"]]
            index.append({"id": rep["id"], "file": fname, "kind": rep["kind"], "label": rep["label"], "span": rep["span"],
                          "from": rep["from"], "to": rep["to"], "headline": r["report"]["headline"],
                          "generated_at": r["generated_at"]})
            saved = True
            print(f"  saved {fname}")
        except reports.NoMaterial as err:
            print(f"Report {rep['id']} not written: {err}")
        except Exception as err:  # noqa: BLE001  any fault: keep the reports there are, finish the run
            kind = "" if isinstance(err, ai.AIError) else f"{err.__class__.__name__}: "
            print(f"Report failed: {kind}{err}"[:1500])
            # Only tries that used tokens are counted (and saved, so a busy day does not commit every run).
            if ai.USAGE["calls"] > before["calls"]:
                rec = tries.setdefault(rep["id"], {"spent": 0, "free": 0})
                rec["spent"] += 1
                save_tries(tries)
                print(f"  tries for {rep['id']} that used tokens: {rec['spent']} of {MAX_SPENT_TRIES}")
        u = ai.USAGE
        print(f"Gemini use this run: {u['calls']} answers, {u['in']} in / {u['out']} out / {u['thinking']} thinking tokens")
    kept = reports.keep_list(index, ist.date())
    for r in index:
        if r not in kept:
            (REPORT_DIR / r["file"]).unlink(missing_ok=True)
            print(f"  old report removed: {r['file']}")
    kept.sort(key=lambda r: (r["to"], r["kind"] == "month"), reverse=True)
    if kept != index or saved:
        save_json(REPORT_DIR / "index.json", kept)
    return kept


# ---------------------------------------------------------------- Telegram
def telegram_run(now, ist, m, rates, cal, index, url):
    """Link the chat, send the morning digest once a day, and alert on big moves."""
    if not telegram.token():
        return {"status": "off"}
    print("Telegram:")
    st = telegram.load()
    before = telegram.snapshot(st)
    info = telegram.sync(st, now.isoformat())
    if info.get("status") == "linked":
        try:
            today = ist.date().isoformat()
            morning = next((x for x in index if x["date"] == today and x["mode"] == "morning"), None)
            due = st.get("digest_last") != today and (ist.hour, ist.minute) >= (7, 0) and ist.hour < 12
            # wait for the AI briefing until 8:45, then send the numbers on their own
            if due and (morning or (ist.hour, ist.minute) >= (8, 45)):
                brief = load_json(BRIEF_DIR / morning["file"], None) if morning else None
                telegram.send(st, telegram.digest_text(ist, brief, m, rates, cal, url))
                st["digest_last"] = today
                print("  sent the morning digest")
            lines = telegram.alert_lines(st, m, rates, ist)
            if lines:
                quiet = ist.hour >= 22 or ist.hour < 7
                telegram.send(st, telegram.alert_text(lines, ist, url), quiet=quiet)
                print(f"  sent {len(lines)} alerts")
        except telegram.TelegramError as e:
            print("  Telegram send failed:", e)
    if telegram.save(st, before):
        print("  saved Telegram state")
    return info


if __name__ == "__main__":
    main()
