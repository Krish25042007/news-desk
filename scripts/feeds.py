"""Fetch RSS feeds, clean them up, drop duplicates and politics, rank stories."""
import calendar
import concurrent.futures as cf
import hashlib
import html
import math
import re
from datetime import datetime, timezone, timedelta
from urllib.parse import urlsplit, urlunsplit

import feedparser
import requests

import sources as S

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}

STOP = set("""a an the of to in on for and or with at by from as is are was were be been it its this that these
those after before over under into up down new says say said will would can could may might than then more most
amid about vs how why what who when where which india indian today news live updates latest""".split())


def story_id(link):
    """Stable id from the link, so the same story keeps its id across runs."""
    p = urlsplit(link.strip())
    canon = urlunsplit((p.scheme, p.netloc.lower(), p.path.rstrip("/"), "", ""))
    return "s" + hashlib.sha1(canon.encode()).hexdigest()[:10]


def clean(text, limit=None):
    text = html.unescape(re.sub(r"<[^>]+>", " ", text or ""))
    text = re.sub(r"\s+", " ", text).strip()
    if limit and len(text) > limit:
        text = text[:limit].rsplit(" ", 1)[0] + "…"
    return text


def parse_time(entry):
    t = entry.get("published_parsed") or entry.get("updated_parsed")
    if t:
        return datetime.fromtimestamp(calendar.timegm(t), tz=timezone.utc)
    raw = entry.get("published") or entry.get("updated") or ""
    for fmt in ("%a, %d %b %Y %H:%M:%S", "%d %b, %Y %z", "%d %b %Y %H:%M:%S"):
        try:
            d = datetime.strptime(raw.strip(), fmt)
            if d.tzinfo is None:  # RBI publishes India time without a zone
                d = d.replace(tzinfo=timezone(timedelta(hours=5, minutes=30)))
            return d.astimezone(timezone.utc)
        except ValueError:
            continue
    return None


def fetch_feed(feed):
    fid, source, url, section = feed
    try:
        r = requests.get(url, headers=UA, timeout=25)
        r.raise_for_status()
        d = feedparser.parse(r.content)
    except Exception as e:  # noqa: BLE001
        return fid, [], f"{e.__class__.__name__}: {str(e)[:80]}"
    items = []
    for e in d.entries:
        link = (e.get("link") or "").strip()
        title = clean(e.get("title"))
        if not link or not title:
            continue
        items.append({
            "id": story_id(link), "title": title, "link": link, "source": source, "feed": fid,
            "section": section, "summary": clean(e.get("summary") or e.get("description"), 420),
            "published": parse_time(e),
        })
    words = S.ONLY_IF_TITLE_HAS.get(fid)
    if words:
        items = [it for it in items if _has(it["title"].lower(), words)]
    return fid, items, None


def _has(text_lower, words):
    for w in words:
        if re.search(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])", text_lower):
            return True
    return False


def is_politics(item):
    low = item["title"].lower()
    if item["section"] in S.INDIA_SECTIONS and _has(low, S.POLITICS_WORDS):
        return True
    return item["section"] in S.WORLD_SECTIONS and _has(low, S.WORLD_POLITICS_WORDS)


def countries_of(item):
    text = item["title"] + " " + item["summary"][:200]
    low = text.lower()
    tags = [c for c, words in S.COUNTRIES.items() if _has(low, words)]
    for cap, c in S.COUNTRY_CAPS.items():
        if re.search(r"(?<![A-Za-z])" + cap + r"(?![A-Za-z])", text) and c not in tags:
            tags.append(c)
    return tags


def tokens(title):
    return {w for w in re.findall(r"[a-z0-9]+", title.lower()) if w not in STOP and len(w) > 2}


def cluster(items):
    """Group the same story told by several outlets. Returns list of clusters."""
    items = sorted(items, key=lambda x: x["published"] or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    clusters = []
    for it in items:
        tk = tokens(it["title"])
        it["_tk"] = tk
        best, best_sim = None, 0.0
        if len(tk) >= 4:
            for c in clusters:
                inter = len(tk & c["_tk"])
                if inter < 3:
                    continue
                sim = inter / len(tk | c["_tk"])
                if sim > best_sim:
                    best, best_sim = c, sim
        if best and best_sim >= 0.45:
            best["members"].append(it)
        else:
            clusters.append({"_tk": tk, "members": [it]})
    return clusters


SECTION_ORDER = [s["id"] for s in S.SECTIONS]
IST = timezone(timedelta(hours=5, minutes=30))


def ist_day(published):
    """The India calendar date a story was published on."""
    t = published if isinstance(published, datetime) else datetime.fromisoformat(published)
    return t.astimezone(IST).date()


def cap_per_day(stories, now, n=None):
    """Keep the n strongest stories from today and n from yesterday (India time), drop anything older.
    The page shows Today and Yesterday as separate sections, so a busy day must not push the
    previous day out (a single cap of 40 once left World, Global economy and India with no yesterday)."""
    n = n or S.MAX_PER_SECTION
    today = now.astimezone(IST).date()
    keep = {today: [], today - timedelta(days=1): []}
    for st in sorted(stories, key=lambda x: x["score"], reverse=True):
        day = ist_day(st["published"])
        if day in keep and len(keep[day]) < n:
            keep[day].append(st)
    return sorted(keep[today] + keep[today - timedelta(days=1)], key=lambda x: x["score"], reverse=True)


def build_stories(all_items, important_ids, important_titles, now):
    """Turn raw feed items into ranked, de-duplicated stories per section."""
    seen_links, kept, dropped_politics = {}, [], 0
    for it in all_items:
        if it["id"] in seen_links:  # same link in two feeds of the same outlet
            prev = seen_links[it["id"]]
            prev["_feeds"].add(it["feed"])
            if S.SECTION_PRIORITY.index(it["section"]) < S.SECTION_PRIORITY.index(prev["section"]):
                prev["section"] = it["section"]
            continue
        max_age = S.MAX_AGE_HOURS_SLOW if it["feed"] in S.SLOW_FEEDS else S.MAX_AGE_HOURS
        pub = it["published"]
        if pub is None or pub < now - timedelta(hours=max_age) or pub > now + timedelta(hours=2):
            continue
        low = it["title"].lower()
        if _has(low, S.JUNK_WORDS):
            continue
        if is_politics(it):
            dropped_politics += 1
            continue
        if it["section"] in ("world", "global", "india") and _has(low, S.SPORTS_WORDS):
            it["section"] = "sports"
        if it["section"] in ("markets", "global", "world") and _has(low, S.COMMODITY_WORDS):
            it["section"] = "commodities"
        it["_feeds"] = {it["feed"]}
        seen_links[it["id"]] = it
        kept.append(it)

    imp_tokens = [tokens(t) for t in important_titles]
    stories = []
    for c in cluster(kept):
        mem = c["members"]
        # lead = the member with the longest summary (most useful to read)
        lead = max(mem, key=lambda m: (len(m["summary"]), m["published"]))
        sections = [m["section"] for m in mem]
        section = max(set(sections), key=lambda s: (sections.count(s), -SECTION_ORDER.index(s)))
        newest = max(m["published"] for m in mem)
        srcs = []
        for m in sorted(mem, key=lambda m: m["published"]):
            if m["source"] not in [x["source"] for x in srcs]:
                srcs.append({"source": m["source"], "link": m["link"]})
        important = any(m["id"] in important_ids for m in mem) or any(
            len(c["_tk"] & t) >= max(3, int(0.5 * len(c["_tk"] | t))) for t in imp_tokens)
        age_h = max(0.0, (now - newest).total_seconds() / 3600)
        score = math.exp(-age_h / 10) * (1 + 0.7 * (len(srcs) - 1)) * (1.6 if important else 1.0)
        if _has(lead["title"].lower(), S.LISTICLE_WORDS):
            score *= 0.4
        st = {
            "id": lead["id"], "title": lead["title"], "summary": lead["summary"], "link": lead["link"],
            "source": lead["source"], "published": newest.isoformat(), "section": section,
            "sources": srcs, "score": round(score, 4), "top": important,
        }
        if section in ("world", "global", "commodities"):
            st["countries"] = countries_of(lead)
        if _has((lead["title"]).lower(), S.BILLIONAIRE_WORDS) and section != "startups":
            st["also"] = ["startups"]
        stories.append(st)

    # The same headline from two feeds (different links) is shown once, the stronger copy.
    best = {}
    for st in stories:
        key = " ".join(re.findall(r"[a-z0-9]+", st["title"].lower()))
        if key not in best or st["score"] > best[key]["score"]:
            best[key] = st
    stories = list(best.values())

    by_section = {s: [] for s in SECTION_ORDER}
    for st in stories:
        by_section[st["section"]].append(st)
        for extra in st.get("also", []):
            by_section[extra].append(st)
    for s in by_section:
        by_section[s] = cap_per_day(by_section[s], now)
    return by_section, dropped_politics


def fetch_all(now):
    print("News feeds:")
    feeds = list(S.FEEDS) + [(fid, src, url, "_importance") for fid, src, url in S.IMPORTANCE_FEEDS]
    all_items, imp_items, health = [], [], {}
    with cf.ThreadPoolExecutor(12) as ex:
        for fid, items, err in ex.map(fetch_feed, feeds):
            health[fid] = {"ok": err is None, "items": len(items), "error": err}
            if err and fid in S.OFTEN_REFUSED and re.search(r"\b(403|418|429)\b", err):
                print(f"  skip {fid:16s}   0 the site refused this server ({err.split(' Client')[0]}); {S.OFTEN_REFUSED[fid]}")
            else:
                print(f"  {'ok  ' if err is None else 'FAIL'} {fid:16s} {len(items):3d} {err or ''}")
            if err:
                continue
            if items and items[0]["section"] == "_importance":
                imp_items.extend(items)
            else:
                all_items.extend(items)
    recent_imp = [i for i in imp_items if i["published"] and i["published"] > now - timedelta(hours=30)]
    by_section, dropped = build_stories(all_items, {i["id"] for i in recent_imp}, [i["title"] for i in recent_imp], now)
    print(f"  {sum(len(v) for v in by_section.values())} stories kept, {dropped} Indian politics stories dropped")
    return by_section, health, dropped
