# News Desk

A personal financial newspaper for Indian markets, the economy and world news. It runs by itself on
GitHub for free: no Claude, no server, no monthly bill.

## What it does

- **About every 30 minutes** it collects headlines from about 60 news feeds and live market numbers, and rebuilds the page.
  An open page picks up the new data by itself every 10 minutes. If the data is over 75 minutes old, the
  "Updated" time at the top turns red and says how old it is.
- **One page, read by date**: Today (only what was published since midnight India time, with the morning
  and evening briefs as short summaries), then News (yesterday's stories and the full briefing),
  Calendar, Rupee, Prices and Reports, one after another as you scroll. Alerts opens from its own menu item. Each topic keeps
  up to 40 stories from today and 40 from yesterday, and yesterday's stories are carried forward from run to
  run, so yesterday stays complete even after the feeds drop them.
- **Twice a day** (the first run after 7 AM and after 4 PM India time) Google Gemini reads those articles and writes:
  - the market story (last session, sectors, FII/DII, global cues)
  - cause-and-effect chains ("US Fed signals higher rates → dollar rises → FIIs sell → rupee weakens")
  - what to watch, government and RBI/SEBI moves, commodities and bullion, companies and founders
  - a country-by-country world roundup
  - a follow-up on stories from the previous briefing
  - detailed explainers for the 30 or so most important stories, written from the full article text
    (a story already explained in one of the last three briefings keeps that explainer, so the AI is not asked twice)
- **Every Saturday** (the first run after 10 AM India time) it writes a **weekly report** for Saturday to
  Friday, and **on the 1st of every month** a **monthly report** for the month before. They live in the Reports
  section, so a day or a week you could not read is never lost:
  - the Nifty 50 move with a chart of every close, the other indices with their range, all 16 sector indices
    (all from NSE's own history), foreign and domestic fund flows, the rupee against the dollar (ECB), and
    gold and Brent crude from the page's own record of evening closes
  - day by day for a week (week by week for a month), how the period unfolded, cause and effect, themes,
    government and RBI/SEBI, companies, world and commodities, and what comes next
  - the AI reads that period's briefings (and, for a month, its weekly reports). Each report is one Gemini
    request, so four or five a month fit easily in the free tier. Weekly reports are kept for this month and
    the last one, monthly reports for a year. The briefings behind them are kept, encrypted, in `state/digests/`
    for 40 days and are not shown on the page.
- Every AI point shows its sources. Points the AI can't tie to a real story are thrown away
  automatically, and market numbers come straight from the data sources, never from the AI.
- Party and election politics is filtered out, in India and abroad. Government policy, budgets, RBI, SEBI
  and geopolitics are kept.

## Private: password lock

The page is locked with a password. Everything it shows (news, prices, briefings) is encrypted
(AES-256) with your password before it is uploaded, so people who find the address, or read the
code on GitHub, see only scrambled data. Search engines are told not to list it.

- The password lives in one place: the `SITE_PASSWORD` secret on GitHub. It is never written in the code.
  Spaces or line breaks before or after it are ignored, so a stray space when pasting does no harm.
- Tick "Remember on this device" and you won't be asked again on that phone or computer.
  The **Lock** button next to the update time forgets it.
- If `SITE_PASSWORD` is missing, nothing is published at all.
- **Changing the password:** edit the secret, then run the workflow once. News, prices and new briefings
  use the new password straight away. Briefings saved under the old password can't be opened any more
  and drop out of the "Briefing" list, so pick a password you'll keep.

## Where things come from

| What | Source |
|---|---|
| Nifty, Bank Nifty, sectors, India VIX, FII/DII, market status | NSE (nseindia.com) |
| Sensex, GIFT Nifty, US / Europe / Asia indices | Moneycontrol price feed |
| Gold, silver, crude, natural gas, copper, USD/INR | Business Insider markets (weekly and monthly reports use Yahoo Finance futures closes for gold and Brent when the page has no close from before the period) |
| Bitcoin | CoinGecko |
| News | Economic Times, Mint, BusinessLine, RBI, SEBI, Inc42, YourStory, BBC, Al Jazeera, DW, France 24, WSJ, FT, MarketWatch, Moscow Times, SCMP, Japan Times, Investing.com, OilPrice.com and more (full list in `scripts/sources.py`) |
| Briefing | Google Gemini 4 Hydrogen (free tier, 20 a day), then Gemini 3.8 Flash, then Gemini 3.5 Flash Lite |
| Story explainers | Gemini 3.5 Flash Lite (500 a day), with 3.8 Flash as backup; never Hydrogen |

## Files

```
scripts/sources.py   ← the only file you normally edit: feeds, sections, filters, AI model, times
scripts/build.py     main script, run by GitHub every 30 minutes
scripts/feeds.py     fetches and cleans the news
scripts/markets.py   fetches the market numbers
scripts/ai.py        talks to Gemini (the instructions to the AI are here)
scripts/reports.py   the weekly and monthly reports: when they are due, their figures and the AI's instructions
scripts/lock.py      encrypts the data with your password
site/                the web page (index.html, style.css, app.js)
site/data/           data the page reads; briefings/ keeps only today, yesterday and the day before (6 at most),
                     reports/ the weekly and monthly reports
state/               the page's own records, all encrypted: briefing digests for the reports, evening closes, fund flows
.github/workflows/update-news.yml   builds and publishes the page (and GitHub's own schedule, as a backup)
.github/workflows/timer.yml         the heartbeat that starts Update news about every 30 minutes
```

## Common changes

- **Add or remove a news source:** edit the `FEEDS` list in `scripts/sources.py`. Each line is
  `("short_id", "Source name", "RSS link", "section")`.
- **Hide more topics:** add words to `POLITICS_WORDS`, `WORLD_POLITICS_WORDS` or `JUNK_WORDS` in `scripts/sources.py`.
- **Change briefing times:** edit `MORNING_AFTER` / `EVENING_AFTER` in `sources.py`. The briefing is written
  by the first run after that time.
- **Change how often it updates:** Settings → Environments → timer → change the wait timer (25 means about every 27 minutes).
- **Use a stronger AI:** turn on billing in Google AI Studio, then put `"gemini-4-carbon"` first in `BRIEF_MODELS` in scripts/sources.py.
- **Write a briefing right now:** on GitHub, open Actions → Update news → Run workflow → choose morning or evening.
- **Write a report right now:** Actions → Update news → Run workflow → in "report" choose week (the last
  complete Saturday to Friday) or month (the last complete month). It replaces that report if it already exists.

You can paste any of these files into Gemini and ask it to make a change. The comments explain each part.

## The timer

GitHub's built-in schedule skips many runs on small repositories (on 6 and 7 December 2026 it ran 2 of about
40 planned updates and missed the 7 AM briefing). So `timer.yml` keeps its own heartbeat: each Timer run waits
25 minutes on GitHub's side, starts Update news, then starts the next Timer run. Waiting uses no machine and
GitHub does not bill it.

It needs one setting: **Settings → Environments → timer → tick "Wait timer" → 25 → Save protection rules.**
Without it, a Timer run starts one update and stops, so it can never run in a fast loop. If the heartbeat ever
stops, the hourly schedule in `timer.yml` restarts it, or press Actions → Timer → Run workflow.

## If something breaks

- **Page not updating** (the time at the top is red): GitHub → Actions tab. Check that Timer runs appear
  about every half hour; if not, press Actions → Timer → Run workflow and check the wait timer setting above.
  Then look at Update news. A red ✗ run shows the error. A green run with a yellow
  warning means setup is unfinished: the warning says what's missing (password secret or Pages). The most common causes are
  an expired Gemini key (make a new one at aistudio.google.com/apikey and paste it into
  Settings → Secrets and variables → Actions → `GEMINI_API_KEY`) or a news site changing its feed.
- **One feed failing** doesn't stop the rest. The page footer lists feeds that didn't respond.
  RBI's own site often refuses GitHub's servers (error 418), so its feed shows as `skip` in the log;
  RBI news still arrives through BusinessLine and Economic Times banking feeds (`bl_rbi`, `et_rbi`).
- **A briefing was skipped** and the log says "tries already used Gemini tokens": two tries for that
  morning or evening got an answer from Gemini but still could not save a briefing. To protect your free
  quota it stops there, and the next morning or evening tries again on its own. To force one now:
  Actions → Update news → Run workflow → pick morning or evening.
- **A report is missing** on a Saturday or the 1st: the log of the first Update news run after 10 AM IST says
  why. "is due; it waits for the next run" means that run wrote a briefing, and the next run writes the report.
  "not written: no briefings" means no briefing was saved that week, so there was nothing to report. "NSE gave
  no index figures" means NSE refused GitHub's server for that run; the next run tries again on its own. "tries
  already used Gemini tokens" works like the briefing guard above. To write it now, see Common changes.
- **How many tokens a briefing used**: open an Update news run around 7 AM or 4 PM IST and look for the
  line "Gemini use this run". Your Google totals are on the usage page of Google AI Studio.
- **GitHub pauses schedules** in repositories with no activity for 60 days. The twice-daily briefing commits
  count as activity, so this shouldn't happen. If it does, Actions → Update news → "Enable workflow".

## Run it on your own computer (optional)

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
GEMINI_API_KEY=your-key SITE_PASSWORD=your-password python scripts/build.py
cd site && python -m http.server 8000     # then open http://localhost:8000
```

Not investment advice. AI can make mistakes; check the linked source before acting.
