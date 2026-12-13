"""Market numbers. These come straight from data sources, never from the AI.

Sources, each with a fallback where one exists:
  NSE (nseindia.com)        Nifty indices, sectors, VIX, breadth, FII/DII, market status
  Moneycontrol price feed   Sensex, GIFT Nifty, US / Europe / Asia indices
  Business Insider markets  gold, silver, crude, natural gas, copper, USD/INR (businessinsider.com/markets)
  CoinGecko                 Bitcoin
  Yahoo Finance             backup for anything above that fails
"""
import re
import time
from datetime import datetime, timezone

import requests

UA = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
}


def _num(x):
    if x is None:
        return None
    if isinstance(x, (int, float)):
        return float(x)
    try:
        return float(str(x).replace(",", "").replace("%", "").replace("+", "").strip())
    except ValueError:
        return None


def _quote(name, price, change=None, pct=None, prev=None, **extra):
    price, change, pct, prev = _num(price), _num(change), _num(pct), _num(prev)
    if price is None:
        return None
    if change is None and prev:
        change = price - prev
    if pct is None and change is not None and prev:
        pct = change / prev * 100
    q = {"name": name, "price": round(price, 4), "change": None if change is None else round(change, 4),
         "pct": None if pct is None else round(pct, 2)}
    q.update({k: v for k, v in extra.items() if v is not None})
    return q


# ---------------------------------------------------------------- NSE
NSE_INDICES = {
    "NIFTY 50": "Nifty 50", "NIFTY BANK": "Bank Nifty", "INDIA VIX": "India VIX",
    "NIFTY MIDCAP 100": "Nifty Midcap 100", "NIFTY SMLCAP 100": "Nifty Smallcap 100",
    "NIFTY NEXT 50": "Nifty Next 50", "NIFTY FIN SERVICE": "Nifty Financial Services",
}
NSE_SECTORS = {
    "NIFTY IT": "IT", "NIFTY AUTO": "Auto", "NIFTY PHARMA": "Pharma", "NIFTY FMCG": "FMCG",
    "NIFTY METAL": "Metal", "NIFTY REALTY": "Realty", "NIFTY PSU BANK": "PSU Bank",
    "NIFTY PVT BANK": "Private Bank", "NIFTY ENERGY": "Energy", "NIFTY MEDIA": "Media",
    "NIFTY OIL AND GAS": "Oil & Gas", "NIFTY CONSR DURBL": "Consumer Durables",
    "NIFTY HEALTHCARE": "Healthcare", "NIFTY CHEMICALS": "Chemicals", "NIFTY CEMENT": "Cement",
}


def nse():
    out = {}
    s = requests.Session()
    s.headers.update(UA)
    s.get("https://www.nseindia.com", timeout=20)
    time.sleep(1)
    j = s.get("https://www.nseindia.com/api/allIndices", timeout=20).json()
    idx, sectors = {}, []
    for row in j.get("data", []):
        sym = row.get("indexSymbol") or row.get("index")
        q = _quote(None, row.get("last"), row.get("variation"), row.get("percentChange"), row.get("previousClose"),
                   high=_num(row.get("high")), low=_num(row.get("low")), open=_num(row.get("open")),
                   week_pct=_pct(row.get("last"), row.get("oneWeekAgoVal")),
                   month_pct=_num(row.get("perChange30d")), year_pct=_num(row.get("perChange365d")),
                   pe=_num(row.get("pe")),
                   year_high=_num(row.get("yearHigh")), year_low=_num(row.get("yearLow")))
        if not q:
            continue
        if sym in NSE_INDICES:
            q["name"] = NSE_INDICES[sym]
            if sym == "NIFTY 50":
                q["advances"], q["declines"] = _num(row.get("advances")), _num(row.get("declines"))
            idx[sym] = q
        elif sym in NSE_SECTORS:
            q["name"] = NSE_SECTORS[sym]
            sectors.append(q)
    out["indices"] = idx
    out["sectors"] = sorted(sectors, key=lambda q: q["pct"] or 0, reverse=True)
    out["breadth"] = {"advances": j.get("advances"), "declines": j.get("declines"), "unchanged": j.get("unchanged")}
    out["nse_timestamp"] = j.get("timestamp")

    try:
        st = s.get("https://www.nseindia.com/api/marketStatus", timeout=20).json()
        cm = next((m for m in st.get("marketState", []) if m.get("market") == "Capital Market"), {})
        out["status"] = {"state": cm.get("marketStatus"), "message": cm.get("marketStatusMessage"),
                         "trade_date": cm.get("tradeDate")}
    except Exception as e:  # noqa: BLE001
        print("  NSE status failed:", e)
    try:
        flows = s.get("https://www.nseindia.com/api/fiidiiTradeReact", timeout=20).json()
        out["flows"] = [{"who": f.get("category"), "date": f.get("date"), "buy": _num(f.get("buyValue")),
                         "sell": _num(f.get("sellValue")), "net": _num(f.get("netValue"))} for f in flows]
    except Exception as e:  # noqa: BLE001
        print("  NSE FII/DII failed:", e)
    return out


def _pct(now, then):
    now, then = _num(now), _num(then)
    if not now or not then:
        return None
    return round((now - then) / then * 100, 2)


# ---------------------------------------------------------------- Moneycontrol
def mc_index(code, name):
    d = requests.get(f"https://priceapi.moneycontrol.com/pricefeed/notapplicable/inidicesindia/{code}",
                     headers=UA, timeout=20).json()["data"]
    return _quote(name, d.get("pricecurrent"), d.get("pricechange"), d.get("pricepercentchange"),
                  d.get("priceprevclose"), high=_num(d.get("HIGH")), low=_num(d.get("LOW")),
                  week_pct=_num(d.get("cl1wPerChange")), month_pct=_num(d.get("cl1mPerChange")),
                  year_pct=_num(d.get("cl1yPerChange")), updated=d.get("lastupd"))


GLOBAL_WANTED = {
    "in;gsx": ("GIFT Nifty", "Asia"),
    "INDU:IND": ("Dow Jones", "US"), "SPX:IND": ("S&P 500", "US"), "CCMP:IND": ("Nasdaq", "US"),
    "gb;FTSE": ("FTSE 100", "Europe"), "de;GDAXI": ("DAX", "Europe"), "fr;CAC": ("CAC 40", "Europe"),
    "JP;N225": ("Nikkei 225", "Asia"), "hk;HSI": ("Hang Seng", "Asia"), "cn;SHI": ("Shanghai", "Asia"),
    "kr;KSP": ("Kospi", "Asia"), "tw;TWI": ("Taiwan", "Asia"), "sg;STI": ("Straits Times", "Asia"),
}


def mc_global():
    j = requests.get("https://priceapi.moneycontrol.com/technicalCompanyData/globalMarket/"
                     "getGlobalIndicesListingData?view=overview&deviceType=W", headers=UA, timeout=20).json()
    cols = [h["name"] for h in j["header"]]
    rows = []
    for block in j.get("dataList", []):
        for r in block.get("data", []):
            row = dict(zip(cols, r))
            sym, nm = row.get("symbol"), row.get("name") or ""
            region = {"US_Market": "US", "European_Market": "Europe", "Asian_Market": "Asia"}.get(block.get("heading"), "")
            if sym in GLOBAL_WANTED:
                nm, region = GLOBAL_WANTED[sym]
            elif not any(k in nm.lower() for k in ["nasdaq", "dax", "hang seng", "shanghai", "kospi", "taiwan"]):
                continue
            q = _quote(nm, row.get("price"), row.get("net_change"), row.get("percent_change"), row.get("prev_close"),
                       week_pct=_num(row.get("weekly_per_change")), month_pct=_num(row.get("monthly_per_change")),
                       state=row.get("state"), region=region,
                       updated=_epoch_ms(row.get("last_updated")))
            if q and not any(x["name"] == q["name"] for x in rows):
                rows.append(q)
    return rows


def _epoch_ms(v):
    try:
        return datetime.fromtimestamp(int(v) / 1000, tz=timezone.utc).isoformat()
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- Business Insider
# In December 2026 markets.businessinsider.com moved to www.businessinsider.com/markets with new markup.
# The old pages now redirect, and the old price-section classes are gone, so gold and crude went missing.
BI_PAGES = [
    ("Gold", "https://www.businessinsider.com/markets/commodities/gold-price", "$/oz"),
    ("Silver", "https://www.businessinsider.com/markets/commodities/silver-price", "$/oz"),
    ("Brent crude", "https://www.businessinsider.com/markets/commodities/oil-price?type=brent", "$/bbl"),
    ("WTI crude", "https://www.businessinsider.com/markets/commodities/oil-price?type=wti", "$/bbl"),
    ("Natural gas", "https://www.businessinsider.com/markets/commodities/natural-gas-price", "$/MMBtu"),
    ("Copper", "https://www.businessinsider.com/markets/commodities/copper-price", "$/t"),
    ("USD/INR", "https://www.businessinsider.com/markets/currencies/usd-inr", "₹"),
]
BI_HTML = dict(UA, Accept="text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")


def bi(name, url, unit):
    t = requests.get(url, headers=BI_HTML, timeout=20).text
    # current markup: data-index-quote-price / -change / -percent on the stock header
    cur = re.search(r'data-index-quote-price\s*>\s*([^<]+?)\s*<', t)
    absv = re.search(r'data-index-quote-change\s*>\s*([^<]+?)\s*<', t)
    rel = re.search(r'data-index-quote-percent\s*>\s*\(?([^<)]+?)\)?\s*<', t)
    if not cur:  # the older markup, in case a page still serves it
        cur = re.search(r'price-section__current-value">([^<]+)<', t)
        absv = re.search(r'price-section__absolute-value">([^<]+)<', t)
        rel = re.search(r'price-section__relative-value">([^<]+)<', t)
    if not cur:
        return None
    return _quote(name, cur.group(1), absv.group(1) if absv else None, rel.group(1) if rel else None, unit=unit, source="Business Insider")


# ---------------------------------------------------------------- Yahoo (backup)
YAHOO = {
    "Gold": "GC=F", "Silver": "SI=F", "Brent crude": "BZ=F", "WTI crude": "CL=F", "Natural gas": "NG=F",
    "Copper": "HG=F", "USD/INR": "USDINR=X", "Sensex": "^BSESN", "Nifty 50": "^NSEI", "Bank Nifty": "^NSEBANK",
    "India VIX": "^INDIAVIX", "Bitcoin": "BTC-USD",
}


# Yahoo answers 429 to a full browser User-Agent sent without its cookies, but serves a plain one.
YAHOO_UA = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}


def yahoo(name):
    sym = YAHOO[name]
    r = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{requests.utils.quote(sym)}",
                     params={"range": "5d", "interval": "1d"}, headers=YAHOO_UA, timeout=20)
    m = r.json()["chart"]["result"][0]["meta"]
    return _quote(name, m.get("regularMarketPrice"), prev=m.get("chartPreviousClose"), source="Yahoo")


def coingecko_btc():
    d = requests.get("https://api.coingecko.com/api/v3/simple/price",
                     params={"ids": "bitcoin", "vs_currencies": "usd,inr", "include_24hr_change": "true"},
                     headers=UA, timeout=20).json()["bitcoin"]
    return _quote("Bitcoin", d["usd"], pct=d.get("usd_24h_change"), inr=d.get("inr"), unit="$")


# ---------------------------------------------------------------- all together
def _try(label, fn, *a):
    try:
        v = fn(*a)
        print(f"  ok   {label}")
        return v
    except Exception as e:  # noqa: BLE001
        print(f"  FAIL {label}: {e.__class__.__name__} {str(e)[:120]}")
        return None


def fetch_all():
    print("Market data:")
    m = {"fetched_at": datetime.now(timezone.utc).isoformat()}
    n = _try("NSE", nse) or {}
    m.update(n)
    idx = m.setdefault("indices", {})

    sensex = _try("Sensex (Moneycontrol)", mc_index, "in%3BSEN", "Sensex")
    if sensex:
        idx["SENSEX"] = sensex
    # NSE blocks some cloud servers. Fall back to Moneycontrol / Yahoo for the big two.
    if "NIFTY 50" not in idx:
        idx["NIFTY 50"] = _try("Nifty (Moneycontrol)", mc_index, "in%3BNSX", "Nifty 50") or _try("Nifty (Yahoo)", yahoo, "Nifty 50")
    if "NIFTY BANK" not in idx:
        idx["NIFTY BANK"] = _try("Bank Nifty (Yahoo)", yahoo, "Bank Nifty")
    if "SENSEX" not in idx or not idx["SENSEX"]:
        idx["SENSEX"] = _try("Sensex (Yahoo)", yahoo, "Sensex")
    m["indices"] = {k: v for k, v in idx.items() if v}

    m["global"] = _try("Global indices (Moneycontrol)", mc_global) or []

    comm = []
    for name, url, unit in BI_PAGES:
        q = _try(f"{name} (Business Insider)", bi, name, url, unit) or _try(f"{name} (Yahoo)", yahoo, name)
        if q:
            q.setdefault("unit", unit)
            comm.append(q)
    btc = _try("Bitcoin (CoinGecko)", coingecko_btc) or _try("Bitcoin (Yahoo)", yahoo, "Bitcoin")
    if btc:
        comm.append(btc)
    m["commodities"] = comm
    return m


if __name__ == "__main__":
    import json
    print(json.dumps(fetch_all(), indent=1)[:4000])
