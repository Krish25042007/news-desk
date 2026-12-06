"""Telegram: the morning digest and alerts for big market moves.

Setup (once): create a bot with @BotFather, save its token as the TELEGRAM_BOT_TOKEN secret, then send
your bot the 6 digit code shown under Alerts on your News Desk page. Only that chat ever gets messages.
Send "stop" to the bot to pause, "start" to resume.

Anyone can find a bot and message it, so linking is strict: only a short message that is exactly the code
counts ("123456", "123 456" or "/start 123456" from the page's link), each chat gets 5 wrong tries, and the
code changes every 24 hours until a chat is linked. After that every other chat is ignored.

The link (chat id, code, what was already sent) is kept in state/telegram.json, encrypted with the site
password like every other data file. The token is never printed.
"""
import html
import json
import os
import re
import secrets
from datetime import datetime, timedelta
from pathlib import Path

import requests

import lock

STATE = Path(__file__).resolve().parent.parent / "state" / "telegram.json"


class TelegramError(Exception):
    pass


def token():
    return os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()


def api(method, **params):
    try:
        r = requests.post(f"https://api.telegram.org/bot{token()}/{method}", json=params, timeout=25)
        d = r.json()
    except Exception as e:  # noqa: BLE001  (never echo the URL: it holds the token)
        raise TelegramError(f"{method}: {e.__class__.__name__}") from None
    if not d.get("ok"):
        raise TelegramError(f"{method}: {d.get('error_code')} {d.get('description', '')[:120]}")
    return d.get("result")


# ---------------------------------------------------------------- state
def load():
    try:
        return lock.unseal(json.loads(STATE.read_text()))
    except FileNotFoundError:
        return {}
    except Exception as e:  # noqa: BLE001
        print(f"  Telegram state unreadable ({e.__class__.__name__}); starting fresh")
        return {}


def save(st, before):
    """Write only when something changed, so the repository is not touched on quiet runs."""
    if json.dumps(st, sort_keys=True) == before:
        return False
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(lock.seal(st), ensure_ascii=False, separators=(",", ":")))
    return True


def snapshot(st):
    return json.dumps(st, sort_keys=True)


# ---------------------------------------------------------------- linking
def send(st, text, quiet=False):
    if not st.get("chat_id") or st.get("paused"):
        return False
    api("sendMessage", chat_id=st["chat_id"], text=text[:4000], parse_mode="HTML",
        link_preview_options={"is_disabled": True}, disable_notification=quiet)
    return True


def _reply(chat_id, text):
    try:
        api("sendMessage", chat_id=chat_id, text=text, parse_mode="HTML", link_preview_options={"is_disabled": True})
    except TelegramError as e:
        print("  Telegram reply failed:", e)


CODE_HOURS = 24
MAX_TRIES = 5


def new_code(st, now_iso):
    st.update(code=f"{secrets.randbelow(900000) + 100000}", code_at=now_iso, tries={})


def code_expired(st, now_iso):
    try:
        return datetime.fromisoformat(now_iso) - datetime.fromisoformat(st["code_at"]) > timedelta(hours=CODE_HOURS)
    except (KeyError, TypeError, ValueError):
        return True


def is_code(text, code):
    """Exactly the code, nothing more: long digit strings that merely contain it do not count."""
    return bool(code) and len(text) <= 24 and re.sub(r"\D", "", text) == code


def sync(st, now_iso):
    """Read new messages: link the chat that sends the code, handle stop and start. Returns what the page shows."""
    if not token():
        return {"status": "off"}
    answered = set()
    try:
        if not st.get("bot"):
            st["bot"] = api("getMe").get("username")
        if not st.get("chat_id") and (not st.get("code") or code_expired(st, now_iso)):
            new_code(st, now_iso)
        for _ in range(5):  # up to 500 messages a run, so a flood cannot bury the real code
            updates = api("getUpdates", offset=st.get("offset", 0), limit=100, timeout=0, allowed_updates=["message"]) or []
            for u in updates:
                st["offset"] = u["update_id"] + 1
                _handle(st, u.get("message") or {}, now_iso, answered)
            if len(updates) < 100:
                break
    except TelegramError as e:
        print("  Telegram:", e)
        return {"status": "error", "bot": st.get("bot"), "message": str(e).split(": ", 1)[-1][:80]}
    if st.get("chat_id"):
        return {"status": "paused" if st.get("paused") else "linked", "bot": st.get("bot"), "since": st.get("linked_at")}
    return {"status": "waiting", "bot": st.get("bot"), "code": st.get("code"), "code_at": st.get("code_at")}


def _handle(st, msg, now_iso, answered):
    chat = msg.get("chat") or {}
    text = (msg.get("text") or "").strip()
    cid = chat.get("id")
    if chat.get("type") != "private" or not cid:
        return  # groups and channels are never served
    if st.get("chat_id"):
        if cid != st["chat_id"]:
            return  # linked: everyone else is ignored, without a reply
        word = text.lower().lstrip("/")
        if word in ("stop", "pause"):
            st["paused"] = True
            _reply(cid, "Paused. Send <b>start</b> to get the digest and alerts again.")
        elif word in ("start", "resume"):
            st["paused"] = False
            _reply(cid, "On. The next digest comes after the 7 AM briefing.")
        return
    tries = st.setdefault("tries", {})
    key = str(cid)
    if tries.get(key, 0) >= MAX_TRIES:
        return
    if is_code(text, st.get("code")):
        st.update(chat_id=cid, linked_at=now_iso, paused=False)
        for k in ("code", "code_at", "tries"):
            st.pop(k, None)
        print("  Telegram: chat linked")
        _reply(cid, "<b>Linked to your News Desk.</b>\nYou will get the morning digest after the 7 AM briefing, "
                    "and a message when Nifty, Bank Nifty, VIX, gold, crude or the rupee make a big move.\n\n"
                    "Send <b>stop</b> to pause and <b>start</b> to turn it back on.")
        return
    if re.search(r"\d", text):  # a wrong guess; a plain hello is not counted
        tries[key] = tries.get(key, 0) + 1
        if tries[key] >= MAX_TRIES:
            print("  Telegram: a chat used up its tries")
            _reply(cid, "Too many wrong codes. Try again when a new code appears, within 24 hours.")
            return
    if cid not in answered:
        answered.add(cid)
        _reply(cid, "Send the 6 digit link code to connect this chat.")


# ---------------------------------------------------------------- formatting
def esc(s):
    return html.escape(str(s or ""), quote=False)


def sgn(v, d=2):
    if v is None:
        return ""
    return f"{'+' if v > 0 else '−' if v < 0 else ''}{abs(v):,.{d}f}"


def qline(label, q, prefix=""):
    if not q or q.get("price") is None:
        return None
    pct = f" ({sgn(q.get('pct'))}%)" if q.get("pct") is not None else ""
    return f"{label} {prefix}{q['price']:,.2f}{pct}"


def _find(rows, name):
    return next((r for r in rows or [] if r.get("name") == name), None)


def nice_date(s):
    """04-Dec-2026 -> Fri 4 Dec"""
    try:
        d = datetime.strptime((s or "")[:11], "%d-%b-%Y")
        return f"{d:%a} {d.day} {d:%b}"
    except ValueError:
        return s or ""


def ampm(hhmm):
    """19:00 -> 7:00 pm"""
    try:
        h, m = (int(x) for x in hhmm.split(":"))
        return f"{h % 12 or 12}:{m:02d} {'am' if h < 12 else 'pm'}"
    except (AttributeError, ValueError):
        return "All day"


def rupee_line(usd):
    if not usd or usd.get("price") is None:
        return None
    pct = usd.get("pct")
    move = "" if pct is None else ", flat" if pct == 0 else f", {abs(pct):.2f}% {'weaker' if pct > 0 else 'stronger'}"
    return f"Rupee ₹{usd['price']:,.2f} per dollar{move}"


def heading(ist):
    if ist.weekday() >= 5:
        return "Weekend desk"
    return "Before the bell" if (ist.hour, ist.minute) < (9, 15) else "Morning desk"


def digest_text(ist, brief, m, fx, cal, url):
    L = [f"<b>{heading(ist)}, {ist:%a} {ist.day} {ist:%b}</b>"]
    b = (brief or {}).get("brief") or {}
    if b.get("headline"):
        L += ["", f"<b>{esc(b['headline'])}</b>", esc(b.get("summary", ""))]
    g = m.get("global") or []
    c = m.get("commodities") or []
    usd = next((r for r in fx or [] if r["code"] == "USD"), None)
    nums = [qline("GIFT Nifty", _find(g, "GIFT Nifty")), qline("S&P 500", _find(g, "S&P 500")),
            qline("Nasdaq", _find(g, "Nasdaq")), qline("Brent", _find(c, "Brent crude"), "$"),
            qline("Gold", _find(c, "Gold"), "$"), rupee_line(usd)]
    nums = [n for n in nums if n]
    if nums:
        L += ["", *nums]
    for f in m.get("flows") or []:
        who = "Domestic funds" if f.get("who") == "DII" else "Foreign investors"
        if f.get("net") is not None:
            L.append(f"{who} {'bought' if f['net'] >= 0 else 'sold'} ₹{abs(f['net']):,.0f} cr net on {esc(nice_date(f.get('date')))}")
    today = ist.date().isoformat()
    todays = [e for e in cal or [] if e["date"] == today and e.get("impact") == "high"]
    if todays:
        L += ["", "<b>Today</b>"]
        for e in todays[:6]:
            L.append(f"{ampm(e['time']) if e.get('time') else 'All day'}  {esc(e['title'])}")
        if len(todays) > 6:
            L.append(f"and {len(todays) - 6} more on the calendar")
    watch = [p.get("text") for p in b.get("watch") or []][:3]
    if watch:
        L += ["", "<b>Watch</b>", *[f"• {esc(w)}" for w in watch]]
    L += ["", f'<a href="{esc(url)}">Open News Desk</a>']
    return "\n".join(L)


# ---------------------------------------------------------------- alerts
def _market_open(status):
    s = (status or {}).get("state") or ""
    return "open" in s.lower() and "close" not in s.lower()


def alert_lines(st, m, fx, ist):
    """Big moves since the last run. Each alert fires once."""
    sent = st.setdefault("alerts", {})
    today = ist.date().isoformat()
    out = []

    def fire(key, line):
        if key not in sent:
            sent[key] = today
            out.append(line)

    status = m.get("status") or {}
    trade = (status.get("trade_date") or "")[:11]
    try:
        trade_is_today = datetime.strptime(trade, "%d-%b-%Y").date() == ist.date()
    except ValueError:
        trade_is_today = False
    idx = m.get("indices") or {}
    if _market_open(status) or trade_is_today:
        for sym, label in (("NIFTY 50", "Nifty 50"), ("NIFTY BANK", "Bank Nifty")):
            q = idx.get(sym)
            if not q or q.get("pct") is None:
                continue
            for thr in (3.5, 2.5, 1.5):
                if abs(q["pct"]) >= thr:
                    d = "up" if q["pct"] > 0 else "down"
                    fire(f"{trade}:{sym}:{d}:{thr}", f"<b>{label} {d} {abs(q['pct']):.2f}%</b> at {q['price']:,.2f}")
                    break
        v = idx.get("INDIA VIX")
        if v and v.get("price"):
            if (v.get("pct") or 0) >= 10:
                fire(f"{trade}:vix:jump", f"<b>India VIX up {v['pct']:.2f}%</b> at {v['price']:.2f}. Traders are paying more for protection.")
            for lvl in (25, 20):
                if v["price"] >= lvl:
                    fire(f"{trade}:vix:{lvl}", f"<b>India VIX above {lvl}</b> at {v['price']:.2f}")
                    break
    weekend = ist.weekday() >= 5 or (ist.weekday() == 0 and ist.hour < 5)
    if not weekend:  # weekend pages still show Friday's move
        for name, label, steps in (("Gold", "Gold", (3, 2)), ("Brent crude", "Brent crude", (5, 3))):
            q = _find(m.get("commodities"), name)
            if not q or q.get("pct") is None:
                continue
            for thr in steps:
                if abs(q["pct"]) >= thr:
                    d = "up" if q["pct"] > 0 else "down"
                    fire(f"{today}:{name}:{d}:{thr}", f"<b>{label} {d} {abs(q['pct']):.2f}%</b> at ${q['price']:,.2f}")
                    break
        usd = next((r for r in fx or [] if r["code"] == "USD"), None)
        if usd:
            if usd.get("prev_year_high") and usd["price"] > usd["prev_year_high"]:
                fire(f"{today}:usdinr:high", f"<b>Rupee at its weakest in a year</b>: ₹{usd['price']:.2f} per dollar")
            if usd.get("pct") is not None and abs(usd["pct"]) >= 0.5:
                d = "weaker" if usd["pct"] > 0 else "stronger"
                fire(f"{today}:usdinr:{d}", f"<b>Rupee {abs(usd['pct']):.2f}% {d}</b> at ₹{usd['price']:.2f} per dollar")
    for f in m.get("flows") or []:
        if f.get("who") != "DII" and f.get("net") is not None and abs(f["net"]) >= 5000:
            fire(f"fii:{f.get('date')}", f"<b>Foreign investors {'sold' if f['net'] < 0 else 'bought'} ₹{abs(f['net']):,.0f} crore</b> "
                                         f"net on {esc(nice_date(f.get('date')))}")
    cutoff = (ist.date() - timedelta(days=10)).isoformat()
    for k in [k for k, d in sent.items() if d < cutoff]:
        del sent[k]
    return out


def alert_text(lines, ist, url):
    return "\n".join([*lines, f"{ist:%I:%M %p} IST".lstrip("0").lower().replace(" ist", " IST"), f'<a href="{esc(url)}">Open News Desk</a>'])
