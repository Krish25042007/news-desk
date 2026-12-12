"""Gemini calls. The AI only writes from articles and numbers we hand it."""
import json
import os
import re
import time

import requests

import sources as S

API = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class AIError(Exception):
    pass


# Every token Google reports in this run, answers that could not be used included.
USAGE = {"calls": 0, "in": 0, "out": 0, "thinking": 0}


def _count(usage):
    USAGE["calls"] += 1
    USAGE["in"] += usage.get("promptTokenCount") or 0
    USAGE["out"] += usage.get("candidatesTokenCount") or 0
    USAGE["thinking"] += usage.get("thoughtsTokenCount") or 0


def _parse_json(text):
    """Read the model's JSON. Small slips (a raw line break inside a string, a comma before a
    closing bracket) are forgiven, so an answer Google already counted is not thrown away."""
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    start, end = text.find("{"), text.rfind("}")
    tries = [text]
    if start >= 0 and end > start:
        tries.append(text[start:end + 1])
    for t in list(tries):
        tries.append(re.sub(r",(\s*[}\]])", r"\1", t))
    first = None
    for t in tries:
        for strict in (True, False):
            try:
                return json.loads(t, strict=strict)
            except json.JSONDecodeError as e:
                first = first or e
    raise first


def _quota(err):
    """From a 429 error: whether a daily limit was hit, and how long Google says to wait."""
    daily, wait = False, None
    for det in err.get("details", []) or []:
        kind = str(det.get("@type", ""))
        if kind.endswith("QuotaFailure"):
            for v in det.get("violations", []) or []:
                if "perday" in str(v.get("quotaId", "")).lower():
                    daily = True
        elif kind.endswith("RetryInfo"):
            m = re.match(r"([\d.]+)s$", str(det.get("retryDelay", "")))
            if m:
                wait = float(m.group(1))
    return daily, wait


def ask(prompt, system, max_tokens=65000, models=None):
    """Try each model in order until one answers with valid JSON."""
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise AIError("GEMINI_API_KEY is not set")
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "maxOutputTokens": max_tokens},
    }
    errors = []
    for model in (models or S.MODELS):
        for attempt in range(3):
            t0 = time.time()
            try:
                r = requests.post(API.format(model=model), headers={"x-goog-api-key": key},
                                  json=body, timeout=600)
                d = r.json()
            except Exception as e:  # noqa: BLE001
                errors.append(f"{model}: {e.__class__.__name__}")
                print(f"    {model} failed after {time.time() - t0:.0f}s: {e.__class__.__name__}")
                if isinstance(e, requests.Timeout):
                    break  # too slow today: next model
                time.sleep(5)
                continue
            if "error" in d:
                code = d["error"].get("code")
                errors.append(f"{model}: {code} {d['error'].get('status')}")
                print(f"    {model} refused after {time.time() - t0:.0f}s: {code} {d['error'].get('message', '')[:150]}")
                if code in (500, 502, 503, 504) and attempt < 2:
                    time.sleep(20 if attempt == 0 else 60)  # busy: wait and try again
                    continue
                if code == 429:
                    daily, wait = _quota(d["error"])
                    if daily:
                        print(f"    {model}: daily free quota used up, moving to the next model")
                    elif wait is not None and wait <= 70 and attempt < 2:
                        print(f"    {model}: per minute limit, waiting {wait:.0f}s")
                        time.sleep(wait + 2)  # a short limit: the same model is free again soon
                        continue
                break  # quota / not found: next model
            _count(d.get("usageMetadata") or {})
            try:
                cand = d["candidates"][0]
                text = "".join(p.get("text", "") for p in cand["content"]["parts"] if not p.get("thought"))
                data = _parse_json(text)
            except Exception as e:  # noqa: BLE001
                errors.append(f"{model}: bad JSON ({e.__class__.__name__}, finish={d.get('candidates', [{}])[0].get('finishReason')})")
                print(f"    {model} gave unusable output: {errors[-1]}")
                break
            usage = d.get("usageMetadata", {})
            print(f"    {model} answered in {time.time() - t0:.0f}s, "
                  f"{usage.get('promptTokenCount')} in / {usage.get('candidatesTokenCount')} out tokens, "
                  f"{usage.get('thoughtsTokenCount') or 0} thinking")
            return data, model
    raise AIError("; ".join(errors))


# ---------------------------------------------------------------- prompts
BRIEF_SYSTEM = """You are the editor of a personal financial newspaper for an Indian finance professional.
You write a short, accurate, plain-English briefing from the material provided, like a good Economic Times or
Financial Times front page, but more connected: you explain causes and effects.

Hard rules:
1. Use ONLY facts found in STORIES and MARKET DATA. No outside knowledge, no guessed numbers, no rumours.
   If something is not in the material, leave it out.
2. Every point must cite one or more story ids from STORIES, like "ids": ["s1a2b3c4d5"]. A point you cannot
   support with a story id must be dropped.
3. All index levels, prices, flows and % changes must be copied exactly from MARKET DATA.
4. Respect dates. Each story has a time in IST. Say "on Friday", "on Saturday" etc. correctly. When markets are
   closed (weekend or holiday) do not say markets moved "today"; refer to the last session date in MARKET DATA.
5. PREVIOUS BRIEFING is old. Never present its events as new. Use it only to say how a continuing story has moved
   on, and only when a current story confirms the new development.
6. The reader has no interest in politics. Skip party and election politics completely, in India and abroad
   (elections, campaigns, party leaders' statements, rallies, parliament fights). Wanted: government policy,
   budget, tax, RBI, SEBI, regulation, and geopolitics (wars, diplomacy, trade, sanctions, what major
   countries are doing).
7. Cause-and-effect chains must name a real mechanism that the cited stories support, for example
   "US Fed signals higher rates -> dollar strengthens -> foreign investors sell Indian shares -> rupee weakens".
   If one link is standard economics rather than reported fact, say "could" or "usually".
8. "watch" lists scheduled events or levels mentioned in the stories. Do not predict prices.
9. Simple words, short sentences. Use ₹, crore and lakh where the sources do.
Return only JSON."""

EXPLAIN_SYSTEM = """You explain news stories to an Indian finance professional who has no time to read the whole
article. Write ONLY from the ARTICLE TEXT given for each story. Do not add outside facts or numbers.
If the text is only a short summary, say less rather than inventing detail.
Plain English, short sentences. Return only JSON."""


def brief_prompt(mode, ist, market_text, stories_text, previous_text, picks_spec):
    day = ist.strftime("%A %d %B %Y")
    shape = {
        "headline": "the single most important takeaway, max 16 words",
        "summary": "2-3 sentences: the big picture for an Indian investor right now",
        "market": {"title": "short title", "paragraphs": ["2-4 short paragraphs on the Indian market: last session, "
                   "breadth, sectors, FII/DII, global cues. Numbers from MARKET DATA only"]},
        "drivers": [{"text": "what is driving Indian markets", "ids": ["story ids"]}],
        "chains": [{"cause": "...", "effect": "...", "india_impact": "what it means for Indian markets, rupee, "
                    "sectors or investors", "ids": ["..."]}],
        "watch": [{"text": "event or level to watch next, with when", "ids": ["..."]}],
        "policy": [{"text": "Indian government / RBI / SEBI move and why it matters", "ids": ["..."]}],
        "corporate": [{"text": "big company, startup, founder or billionaire news", "ids": ["..."]}],
        "commodities": [{"text": "gold, silver, crude and other commodities: what moved and why", "ids": ["..."]}],
        "world": [{"region": "one of: United States, China, Russia & Ukraine, Europe, Middle East, Japan & Korea, "
                   "South Asia, Africa & Latin America, Global", "points": [{"text": "...", "ids": ["..."]}]}],
        "followups": [{"text": "how a story from PREVIOUS BRIEFING developed since", "ids": ["..."]}],
        "calendar": [{"date": "YYYY-MM-DD", "time": "HH:MM in IST, or empty if no time is stated",
                      "title": "short name of a scheduled Indian event, e.g. RBI policy decision, GST Council meeting",
                      "ids": ["..."]}],
        "picks": picks_spec,
    }
    when = ("MORNING briefing, written before the Indian market opens at 9:15 AM. Focus: what happened since the "
            "last close, overnight global cues, and what to watch in the coming session."
            if mode == "morning" else
            "EVENING briefing, written after the Indian market closes at 3:30 PM. Focus: how the market closed and "
            "why, the day's big business and world news, and what to watch tomorrow.")
    return f"""Briefing date: {day}, {ist.strftime('%I:%M %p')} IST. This is the {when}

Counts: drivers 3-5, chains 3-5, watch 3-6, policy 2-5, corporate 3-6, commodities 2-4, world 5-8 regions with
1-3 points each, followups 0-4 (empty list if none), calendar 0-8: only future Indian events (RBI, SEBI,
government, budget, GST Council, index changes, big company events) whose date is stated in a story; work
out the full date from the story time; skip IPO dates and US Fed meetings, which come from other sources. "picks": the most important story ids per section, for
detailed explainers; prefer stories with real substance over listicles and stock tips.

Return JSON in exactly this shape:
{json.dumps(shape, ensure_ascii=False, indent=1)}

=== MARKET DATA (exact numbers) ===
{market_text}

=== PREVIOUS BRIEFING (old, for continuity only) ===
{previous_text}

=== STORIES (id | section | source | time IST | title — summary) ===
{stories_text}
"""


def explain_prompt(batch):
    parts = []
    for s in batch:
        parts.append(f"--- STORY {s['id']}\nTitle: {s['title']}\nSource: {s['src']} | Published: {s['time']}\n"
                     f"Section: {s['section']}\nARTICLE TEXT ({'full article' if s['full'] else 'summary only'}):\n{s['text']}\n")
    shape = {"explainers": [{
        "id": "story id",
        "what": ["2-3 short paragraphs: what happened, who, key facts and figures"],
        "why": "1-2 sentences: why it matters",
        "impact": "1-2 sentences on the effect on Indian markets, sectors, rupee, investors or the economy; "
                  "empty string if there is no clear link",
        "numbers": ["up to 4 key figures, each like 'Net loss: ₹705 crore'"],
    }]}
    return ("Write an explainer for every story below.\nReturn JSON in exactly this shape:\n"
            + json.dumps(shape, ensure_ascii=False, indent=1) + "\n\n" + "\n".join(parts))
