"""Currency board: the rupee against the currencies that matter to an Indian reader.

Live quotes come from Business Insider (the same source as USD/INR on the board).
One week, one month and one year changes and the 52 week range are measured against the
European Central Bank's daily reference rates (through the free Frankfurter API).
The UAE dirham is fixed at 3.6725 per US dollar, so AED/INR follows USD/INR exactly.
"""
import re
from datetime import date, timedelta

import requests

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
AED_PEG = 3.6725

# code, name, rupees per how many units, Business Insider page
CURRENCIES = [
    ("USD", "US dollar", 1, "usd-inr"),
    ("EUR", "Euro", 1, "eur-inr"),
    ("GBP", "British pound", 1, "gbp-inr"),
    ("JPY", "Japanese yen", 100, "jpy-inr"),
    ("AED", "UAE dirham", 1, None),
    ("CNY", "Chinese yuan", 1, "cny-inr"),
    ("SGD", "Singapore dollar", 1, None),
]


def _num(s):
    try:
        return float(str(s).replace(",", "").replace("%", "").replace("+", "").strip())
    except (TypeError, ValueError):
        return None


def bi_quote(slug):
    # Business Insider moved its market pages to www.businessinsider.com/markets in December 2026, with new markup.
    t = requests.get(f"https://www.businessinsider.com/markets/currencies/{slug}", headers=UA, timeout=20).text
    cur = re.search(r'data-index-quote-price\s*>\s*([^<]+?)\s*<', t)
    ab = re.search(r'data-index-quote-change\s*>\s*([^<]+?)\s*<', t)
    rel = re.search(r'data-index-quote-percent\s*>\s*\(?([^<)]+?)\)?\s*<', t)
    if not cur:  # the older markup, in case a page still serves it
        cur = re.search(r'price-section__current-value">([^<]+)<', t)
        ab = re.search(r'price-section__absolute-value">([^<]+)<', t)
        rel = re.search(r'price-section__relative-value">([^<]+)<', t)
    if not cur:
        return None
    return {"price": _num(cur.group(1)), "change": _num(ab.group(1)) if ab else None, "pct": _num(rel.group(1)) if rel else None}


def ecb_history(today):
    """Rupees per unit of each currency, by ECB date, for the past year and a bit."""
    start = (today - timedelta(days=400)).isoformat()
    codes = ",".join(c for c, *_ in CURRENCIES if c != "AED")
    j = requests.get(f"https://api.frankfurter.app/{start}..?from=INR&to={codes}", headers=UA, timeout=30).json()
    hist = {c: [] for c, *_ in CURRENCIES}
    for d in sorted(j.get("rates", {})):
        for c, v in j["rates"][d].items():
            if v:
                hist[c].append((d, 1 / v))
    hist["AED"] = [(d, v / AED_PEG) for d, v in hist["USD"]]
    return hist


def _value_on_or_before(series, day):
    best = None
    for d, v in series:
        if d <= day:
            best = v
        else:
            break
    return best


def _pct(now, then):
    return None if not now or not then else round((now - then) / then * 100, 2)


def fetch_all(usd_quote=None, today=None):
    print("Currencies:")
    today = today or date.today()
    try:
        hist = ecb_history(today)
        print(f"  ok   ECB history ({len(hist['USD'])} days)")
    except Exception as e:  # noqa: BLE001
        print(f"  FAIL ECB history: {e.__class__.__name__}")
        hist = {}
    live = {}
    if usd_quote and usd_quote.get("price"):
        live["USD"] = {k: usd_quote.get(k) for k in ("price", "change", "pct")}
    for code, _, _, slug in CURRENCIES:
        if slug and code not in live:
            try:
                q = bi_quote(slug)
                if q and q["price"]:
                    live[code] = q
                    print(f"  ok   {code}/INR (Business Insider)")
            except Exception as e:  # noqa: BLE001
                print(f"  FAIL {code}/INR: {e.__class__.__name__}")
    if "USD" in live:
        u = live["USD"]
        live["AED"] = {"price": u["price"] / AED_PEG,
                       "change": None if u.get("change") is None else u["change"] / AED_PEG, "pct": u.get("pct")}

    rows = []
    for code, name, unit, _ in CURRENCIES:
        series = hist.get(code) or []
        q = live.get(code)
        source = "Business Insider" if code not in ("AED", "SGD") else None
        if code == "AED":
            source = "USD/INR at the fixed 3.6725 peg"
        if not q and series:
            # no live quote: use the latest ECB reference rate and its change from the day before
            (d1, v1) = series[-1]
            v0 = series[-2][1] if len(series) > 1 else None
            q = {"price": v1, "change": None if v0 is None else v1 - v0, "pct": _pct(v1, v0), "asof": d1}
            source = "ECB reference rate"
        if not q or not q.get("price"):
            continue
        p = q["price"]
        year = [v for d, v in series if d >= (today - timedelta(days=365)).isoformat()]
        row = {
            "code": code, "name": name, "unit": unit,
            "price": round(p * unit, 4), "change": None if q.get("change") is None else round(q["change"] * unit, 4),
            "pct": q.get("pct"), "source": source, "asof": q.get("asof"),
            "week_pct": _pct(p, _value_on_or_before(series, (today - timedelta(days=7)).isoformat())),
            "month_pct": _pct(p, _value_on_or_before(series, (today - timedelta(days=30)).isoformat())),
            "year_pct": _pct(p, _value_on_or_before(series, (today - timedelta(days=365)).isoformat())),
        }
        if year:
            row["year_low"] = round(min(year + [p]) * unit, 4)
            row["year_high"] = round(max(year + [p]) * unit, 4)
            row["prev_year_high"] = round(max(year) * unit, 4)
        rows.append(row)
    return rows


if __name__ == "__main__":
    for r in fetch_all():
        print(r)
