"""Upcoming events for the calendar and the session rail. All dates and times are IST.

Sources (all free, no keys):
  NSE event calendar      board meetings for results, buybacks, splits (Nifty 500 companies only)
  NSE IPO pages           IPOs open now and coming up, with subscription so far
  NSE holiday list        trading holidays
  Forex Factory           high impact global data and central bank decisions this week
  Federal Reserve         FOMC meeting dates beyond this week
The AI briefing adds dated Indian policy events it finds in the day's stories (see build.py).
"""
import csv
import io
import re
import time
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import requests

IST = timezone(timedelta(hours=5, minutes=30))
NY = ZoneInfo("America/New_York")
UA = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
}


def _nse_date(s):
    try:
        return datetime.strptime(s.strip(), "%d-%b-%Y").date()
    except (ValueError, AttributeError):
        return None


def _event(d, title, kind, region, source, time_=None, detail="", link=None, impact="normal"):
    return {"date": d.isoformat(), "time": time_, "title": title, "kind": kind, "region": region,
            "detail": detail, "source": source, "link": link, "impact": impact}


def _clean(text):
    """Feed titles sometimes carry hyphens; the page copy avoids them, except between
    numbers, where they mean a range (2021-22, 10-12 Dec)."""
    text = re.sub(r"(\d)-(\d)", "\\1\u2011\\2", text)
    text = re.sub(r"\s*-\s*", " ", text).replace("  ", " ").strip()
    return text.replace("\u2011", "-")


# ---------------------------------------------------------------- NSE
def nse_session():
    s = requests.Session()
    s.headers.update(UA)
    s.get("https://www.nseindia.com", timeout=20)
    time.sleep(1)
    return s


def nifty500():
    t = requests.get("https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv", headers=UA, timeout=20).text
    out = {}
    for row in csv.DictReader(io.StringIO(t)):
        name = re.sub(r"\s+(Ltd\.?|Limited)$", "", row.get("Company Name", "").strip())
        out[row.get("Symbol", "").strip()] = name
    return out


def short_company(name):
    return re.sub(r"\s+(Limited|Ltd\.?)$", "", name.strip())


def board_meetings(s, n500, today):
    out = []
    for e in s.get("https://www.nseindia.com/api/event-calendar", timeout=20).json():
        sym = e.get("symbol", "")
        d = _nse_date(e.get("date"))
        if not d or d < today or sym not in n500:
            continue
        purpose = e.get("purpose", "")
        name = n500[sym] or short_company(e.get("company", sym))
        if "Financial Results" in purpose:
            out.append(_event(d, f"{name} results", "results", "India", "NSE",
                              detail="Board meeting to approve results. Most companies report after the market closes."))
        elif any(k in purpose for k in ("Buyback", "Stock Split", "Bonus", "Dividend", "Delisting")):
            what = purpose.split("/")[0].strip().lower()
            out.append(_event(d, f"{name}: {what}", "corporate", "India", "NSE",
                              detail=_clean(e.get("bm_desc", ""))[:180]))
    return out


def _price_band(p):
    nums = re.findall(r"\d+(?:\.\d+)?", p or "")
    if len(nums) >= 2:
        return f"Price band ₹{nums[0]} to ₹{nums[1]}"
    return f"Price ₹{nums[0]}" if nums else ""


def ipos(s, today):
    out = []
    current = s.get("https://www.nseindia.com/api/ipo-current-issue", timeout=20).json()
    upcoming = s.get("https://www.nseindia.com/api/all-upcoming-issues?category=ipo", timeout=20).json()
    for x in current + upcoming:
        name = short_company(x.get("companyName", ""))
        sme = (x.get("series") or "").upper() == "SME"
        label = f"{name} SME IPO" if sme else f"{name} IPO"
        start, end = _nse_date(x.get("issueStartDate")), _nse_date(x.get("issueEndDate"))
        band = _price_band(x.get("issuePrice"))
        times = x.get("noOfTime")
        sub = ""
        try:
            sub = f"Subscribed {float(times):.2f} times so far." if times not in (None, "") else ""
        except ValueError:
            pass
        impact = "normal" if sme else "high"
        if start and start >= today:
            out.append(_event(start, f"{label} opens", "ipo", "India", "NSE", detail=f"{band}. Closes {end:%a %d %b}." if end else band, impact=impact))
        if end and end >= today:
            out.append(_event(end, f"{label} closes", "ipo", "India", "NSE", detail=" ".join(p for p in (band + ".", sub) if p.strip(".")), impact=impact))
    return out


def holidays(s, today):
    j = s.get("https://www.nseindia.com/api/holiday-master?type=trading", timeout=20).json()
    out = []
    for h in j.get("CM", []):
        d = _nse_date(h.get("tradingDate"))
        if d and today <= d <= today + timedelta(days=45) and d.weekday() < 5:
            out.append(_event(d, f"Market holiday: {h.get('description', '').strip()}", "holiday", "India", "NSE",
                              detail="NSE and BSE are closed for trading.", impact="high"))
    return out


# ---------------------------------------------------------------- global
REGION = {"USD": "US", "EUR": "Euro area", "GBP": "UK", "JPY": "Japan", "CNY": "China"}
RATE_TITLES = {
    ("USD", "Federal Funds Rate"): "US Fed rate decision",
    ("EUR", "Main Refinancing Rate"): "ECB rate decision",
    ("GBP", "Official Bank Rate"): "Bank of England rate decision",
    ("JPY", "BOJ Policy Rate"): "Bank of Japan rate decision",
}
FRIENDLY = {
    "Non-Farm Employment Change": "US jobs report (non farm payrolls)",
    "CPI m/m": "CPI inflation, month on month", "CPI y/y": "CPI inflation, year on year",
    "Core CPI m/m": "core CPI inflation, month on month", "Core CPI y/y": "core CPI inflation, year on year",
    "Core PCE Price Index m/m": "core PCE inflation", "Advance GDP q/q": "GDP, first estimate",
    "GDP m/m": "GDP, month on month", "FOMC Meeting Minutes": "Fed meeting minutes",
}
SKIP = ("Press Conference", "Statement", "Projections", "Speaks", "Testifies", "Monetary Policy Report")


def forex_factory(today):
    rows = requests.get("https://nfs.faireconomy.media/ff_calendar_thisweek.json", headers=UA, timeout=20).json()
    out = []
    for r in rows:
        cur, title = r.get("country"), r.get("title", "")
        if r.get("impact") != "High" or cur not in REGION or any(k in title for k in SKIP):
            continue
        try:
            when = datetime.fromisoformat(r["date"]).astimezone(IST)
        except (KeyError, ValueError):
            continue
        if when.date() < today:
            continue
        name = RATE_TITLES.get((cur, title))
        kind = "central bank" if name else "macro"
        if not name:
            name = f"{REGION[cur]} {FRIENDLY.get(title, _clean(title))}"
        bits = []
        if r.get("forecast"):
            bits.append(f"Forecast {r['forecast']}")
        if r.get("previous"):
            bits.append(f"previous {r['previous']}")
        detail = ", ".join(bits) + ("." if bits else "")
        out.append(_event(when.date(), name, kind, REGION[cur], "Forex Factory", when.strftime("%H:%M"), detail, impact="high"))
    return out


MONTHS = {m: i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August",
                                       "September", "October", "November", "December"], 1)}


def fed_meetings(today):
    """FOMC meetings from the Fed's own calendar; the decision is at 2 pm New York time on the last day."""
    t = requests.get("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", headers=UA, timeout=30).text
    out = []
    for year in (today.year, today.year + 1):
        i = t.find(f"{year} FOMC Meetings")
        if i < 0:
            continue
        seg = t[i:i + 20000]
        j = seg.find("FOMC Meetings", 20)
        seg = seg[:j] if j > 0 else seg
        for month, days in re.findall(r'fomc-meeting__month[^>]*>\s*<strong>([^<]+)</strong>.*?fomc-meeting__date[^>]*>([^<]+)<', seg, re.S):
            month = month.split("/")[-1].strip()
            last = re.findall(r"\d+", days)
            if month not in MONTHS or not last:
                continue
            try:
                ny = datetime(year, MONTHS[month], int(last[-1]), 14, 0, tzinfo=NY)
            except ValueError:
                continue
            when = ny.astimezone(IST)
            if when.date() >= today:
                out.append(_event(when.date(), "US Fed rate decision", "central bank", "US", "Federal Reserve",
                                  when.strftime("%H:%M"), "Scheduled FOMC meeting. Statement at 2 pm New York time.",
                                  "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", "high"))
    return out


# RBI publishes the MPC schedule once a year (the 2026-27 list came out in March 2026).
# Decision day is the last day; the governor speaks at 10:00 IST. Add the 2027-28 dates here
# when RBI announces them; until then the briefing's own calendar picks them up from the news.
RBI_MPC = [("2027-02-03", "2027-02-05")]


def rbi_meetings(today):
    out = []
    for start, end in RBI_MPC:
        d = date.fromisoformat(end)
        if d >= today:
            out.append(_event(d, "RBI policy decision", "central bank", "India", "Reserve Bank of India", "10:00",
                              f"MPC meets {date.fromisoformat(start).strftime('%a %d %b')} to {d.strftime('%a %d %b')}. "
                              "Repo rate and stance at 10 am.",
                              "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx", "high"))
    return out


# ---------------------------------------------------------------- all together
def _try(label, fn, *a):
    try:
        v = fn(*a)
        print(f"  ok   {label} ({len(v)})")
        return v
    except Exception as e:  # noqa: BLE001
        print(f"  FAIL {label}: {e.__class__.__name__} {str(e)[:120]}")
        return []


def fetch_all(today=None):
    print("Calendar:")
    today = today or datetime.now(IST).date()
    events = []
    try:
        s = nse_session()
        n500 = _try("Nifty 500 list", lambda: list(nifty500().items()))
        n500 = dict(n500)
        if n500:
            events += _try("NSE board meetings", board_meetings, s, n500, today)
        events += _try("NSE IPOs", ipos, s, today)
        events += _try("NSE holidays", holidays, s, today)
    except Exception as e:  # noqa: BLE001
        print(f"  FAIL NSE session: {e.__class__.__name__}")
    ff = _try("Forex Factory", forex_factory, today)
    events += ff
    fed = _try("Federal Reserve", fed_meetings, today)
    have = {(e["date"], e["title"]) for e in ff}
    # Forex Factory's US Fed decision this week wins over the Fed page entry for the same night
    events += [e for e in fed if (e["date"], e["title"]) not in have][:3]
    events += rbi_meetings(today)
    events.sort(key=lambda e: (e["date"], e["time"] or "99:99", e["kind"] != "holiday", e["title"]))
    near = (today + timedelta(days=60)).isoformat()
    far = (today + timedelta(days=100)).isoformat()  # the next RBI or Fed meeting can sit further out
    return [e for e in events if e["date"] <= near or (e["kind"] == "central bank" and e["date"] <= far)]


def from_briefing(items, today):
    """Dated Indian events the AI found in the stories, each tied to story ids."""
    out = []
    for it in items or []:
        try:
            d = date.fromisoformat(str(it.get("date", ""))[:10])
        except ValueError:
            continue
        if d < today or d > today + timedelta(days=45):
            continue
        tm = str(it.get("time") or "")
        tm = tm if re.fullmatch(r"[0-2]\d:[0-5]\d", tm) else None
        title = _clean(str(it.get("title", "")))[:120]
        if not title or re.search(r"\b(IPO|Fed|FOMC)\b", title):
            continue  # covered by the NSE and Fed sources
        if any(d.isoformat() == end for _, end in RBI_MPC) and re.search(r"\b(RBI|MPC|repo|policy)\b", title, re.I):
            continue  # already on the calendar from the RBI schedule
        ev = _event(d, title, "news", "India", "Briefing", tm)
        ev["ids"] = it.get("ids", [])
        out.append(ev)
    return out


if __name__ == "__main__":
    import json
    print(json.dumps(fetch_all(), indent=1, ensure_ascii=False)[:5000])
