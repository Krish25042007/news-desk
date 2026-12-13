---
name: news-desk-design
description: House rules for the News Desk site in this repository (site/ and the data it shows). Use for any change to its pages, styles, scripts, copy, charts, calendar, currency board or Telegram messages, and before reaching for frontend-design, redesign-existing-projects, landing-page-design, dataviz, ux-copy or accessibility-review on this project. It decides where those skills disagree.
---

# News Desk design

News Desk is a private, password locked morning sheet for one reader: an Indian finance professional who
reads it before the market opens at 9:15 AM IST, checks it during the session, and reviews it after the
3:30 PM close. They want facts with sources, cause and effect, no party politics, and nothing that looks
like a template.

## The idea

**One page you can read in a minute, then tap into what interests you.** On 2026-12-06 the reader said the
page was too complex and asked for a single summary page: they skim it, tap a headline, and read that story
on the news page. Simplicity wins over everything below.

- **Status line, not a timeline.** The 24 hour session rail and the big mode heading were removed at the
  reader's request. A small line says where the IST trading day is (Before the bell, Market open, After the
  close, Weekend, Market holiday) with a countdown. Do not bring the rail back unless the reader asks.
- **Fixed numbers row.** The same eight figures every time, so the eye knows where to look: Nifty 50,
  Sensex, Bank Nifty, India VIX, GIFT Nifty, gold, Brent crude, USD/INR.
- **Headlines lead to stories.** Every headline is a button that opens that story's explainer in the sheet.
- **One scrolling page, read by date (2026-12-12).** The reader asked for the sections in this order, one after
  another as you scroll: Today, News, Calendar, Rupee, Prices. On 2026-12-13 they added Reports, and the same day asked for it last, after Prices. Today holds only what was published on the
  current India date (00:00 to 23:59) and starts again at midnight; News holds the day before, then the full
  briefing. Morning Brief and Evening Brief are short summaries on Today; the long analysis lives once, in News.
  A story, figure or event is never shown in two sections. Alerts is not in the scroll and opens only from its
  nav item.

**Coming back, reading more, learning more.** On 2026-12-12 the reader asked for animation and for
things that make them open the page again and again and help them read and learn more. Added in the same
plain style, all kept in this browser only (localStorage keys nd-habit and nd-seen, never sent anywhere):

- A reading line under the status line: the streak in days and a daily goal of 5 stories, with a small ring.
- Read and new marks on headlines and news rows: plain words (", read" muted, ", new" magenta), no pills.
  A story counts as read when its explainer opens (Today headline, news row, reader, source link sheet).
- "N new stories since your last visit" over Today's news by topic. The last visit is when the page was last
  hidden or closed.
- Next unread story at the end of every explainer, without an arrow glyph.
- Test yourself, the last part of the full briefing: one question per cause and effect chain, the For India
  answers of the other chains as the wrong options, answers kept per briefing.
- More glossary terms (repo rate, CPI, GDP, P/E, GIFT Nifty, IPO, SIP, bond yield, fiscal deficit, Brent,
  India VIX), one tip per term on the page, and a Term of the day as the last part of the briefing.

## Page map

- **Header:** logo, update time, the Aa Display menu (text size 90 to 130%, theme Automatic, Light or Dark,
  both kept in localStorage and applied by gate.js before the first paint), Lock. A bell links to Alerts on phones.
- **The day:** one status line: mode name with a dot (magenta while the market is open) and the countdown.
- **Nav:** Today, News, Calendar, Rupee, Prices, Reports, then Alerts set apart by a thin rule. A floating bar on wide
  screens that gains a frosted band once the page scrolls (nav-sentinel), a bottom tab bar under 1024 px (Alerts
  moves to the header bell there). A nav item jumps to its section with the section rule just under the bar; the
  item for the section in view is marked as you scroll, and the address follows (#today, #news, #calendar,
  #rupee, #prices, #reports) so a reload returns there. Older links (#news/markets, #brief) land on News. Skip to content
  is handled in app.js so it never changes the address.
- **Every section starts the same way:** a rule, the name (heading 3), the date it covers, one line on what is in it.
- **1. Today** (stories dated today in India time only):
  1. The numbers row (eight fixed figures).
  2. Morning brief and Evening brief side by side: headline, the first two sentences of the summary, three points
     to watch and "Full analysis in News", which opens that briefing in full. Before it is written, the card says
     when it arrives.
  3. On the calendar today, only when there is something today.
  4. Today's news by topic: every section that has stories today, three headlines each with Show all, read down
     the first column and then the second. Empty topics are left out.
- **2. News:** yesterday's stories by topic, the same way, then The full briefing with its picker (today, yesterday and the day before only, six at most, as the reader asked on 2026-12-13) and reading time:
  last session (prose, Nifty ranges, breadth, sector bars), what to watch (only for a briefing that is not on
  Today), cause and effect, sentiment and flows, companies, government with RBI and SEBI, world and bullion,
  following up, Test yourself, Term of the day. Calendar lists, the rupee table and the world price table are
  not repeated here. A contents list sits beside it on wide screens and is a row of buttons on phones. An older
  briefing shows the figures saved with it (market_snapshot). Companies and World can be hidden with Hide.
- **3. Calendar:** from tomorrow (today's events are on Today), grouped by week and day, filters, SME IPOs hidden
  unless asked.
- **4. Rupee:** rupees per unit, coloured from the rupee's side (red means the rupee lost ground), with the
  legend written out under the table.
- **Figures:** every move has a drawn triangle (CSS, never a glyph) beside a signed number, N/A when a value
  is missing, and th scope on every table. Sector bars are a list with a stronger zero line.
- **5. Prices:** Indian indices, world markets, commodities. Sector moves and fund flows are in the briefing and the reports only.
- **6. Reports (2026-12-13, last on the page since the reader asked for it after Prices):** the reader asked for one consolidated report for every week and one for every
  month, "whenever I fail to read the news". A week is Saturday to Friday, written on Saturday after 10 am; a
  month is the calendar month, written on the 1st. Designed in Figma first (file "News Desk: weekly and monthly
  reports"). Month buttons when there is more than one month, then a tablist: the weeks in order, then the
  month, with the next ones as disabled tabs that say when they arrive. A magenta line slides under the chosen
  tab. The report: headline, summary, byline; then a contents list like the briefing's and the parts At a
  glance (the Nifty move counting up, a line chart of every close with the last close as a dashed line, a
  crosshair and tooltip on pointer, touch and arrow keys, the other indices with ranges), Day by day (week by
  week for a month; hovering a day lights its point on the chart), Sectors and money, How the week unfolded,
  Cause and effect, Themes, Government RBI and SEBI, Companies, World and commodities, Next week. Every figure
  comes from NSE history, the ECB or the page's own record of evening closes; the AI writes words only. A
  missing figure is said in words, never filled in. A new report gets ", new" on its tab and a short notice on
  Today until it has been opened. Loading is a skeleton, a failed file says so with Try again.
- **Alerts:** a page of its own with Back to the page. Telegram status, pairing code and setup steps. Pairing codes
  exist only inside the encrypted data.
- **Caret:** no blinking text caret appears when a click lands on text that cannot be edited (caret-color on body);
  fields keep theirs.
- **Lock:** show password, Caps Lock warning, plain error, and forgiveness for spacing and capital slips.
  gate.js (in head, because the CSP blocks inline scripts) hides the page before first paint on a device
  that has not kept its key, so the page frame never flashes before the lock.

## Tokens

Colour comes from Indian banknotes: the lavender of the ₹100 note for raised bands, the magenta of the
₹2000 note for "now" and focus. Green and red only for moves.

| Role | Light | Dark |
|---|---|---|
| Paper | #FFFFFF | #181818 |
| Raised (sheet, menus, reader) | #F6F5FA | #1F1F1F |
| Rail band | #EEEBF7 | #272727 |
| Rule | #DEDAEA | #313131 |
| Ink | #1B1630 | #F3F1F8 |
| Muted ink | #5E5873 | #A9A3BC |
| Now and focus (magenta) | #B0125B | #FF5C9D |
| Field border (inputs, picker; 3:1 on paper) | #8C86A0 | #706A84 |
| Up | #0B7A3A | #4ADE80 |
| Down | #C42323 | #FF7B7B |

Dark backgrounds use only the approved set (#000000, #181818, #1F1F1F, #272727, #313131, #131209).

**Type.** Poppins (drawn in Ahmedabad by Indian Type Foundry) for all words and for standalone figures.
Geist Mono only where figures sit in columns (the numbers row, tables, event times), because Poppins has no tabular digits.
Both are self hosted in site/fonts. Sizes and weights come from the named text styles (heading-N,
title-N, body-N, caption-N) on the Tailwind type scale. No italics, nothing above semibold.

**Space and shape.** Spacing tokens 0, 2, 4, 8, 12, 16, 24, 32, 40, 48, 64, 80, 96. Tailwind radii, with the
nested radius formula. Radius follows hierarchy: sheets, menus and buttons are rounded, lists and tables are not
boxed at all.

## Where the skills disagree, and what wins here

Order: the reader's own words, then this file, then landing-page-design part B and the redesign skill's
design values for concrete numbers, then frontend-design for direction, then dataviz for charts, then
ux-copy and accessibility-review.

| Topic | Conflict | Decision for News Desk |
|---|---|---|
| Scroll reveals | landing-page-design and redesign describe section reveals; frontend-design calls fade and slide on every section a generated look | The reader said the page looked generated, so their words win: no section fades or slides on load. On 2026-12-12 they asked for animation, so motion follows the data and the reader's actions only: prices roll into place and flash green or red when an update changes them, range dots and bars move in the first time they are seen, a pulse on the status dot while the market is open, a thin reading progress line, expand, sheet, quiz feedback. Every motion uses cubic-bezier(.22,1,.36,1), 500ms for movement, 300ms for colour, and all of it is off under reduced motion |
| Hero heading gradient | landing-page-design B5 asks for it; frontend-design warns about decorative accents | The reader asked for a plain summary page, so there is no hero heading and no gradient anywhere |
| Cards | landing pages often use cards; frontend-design and redesign call the uniform card kit generic | No card grids. A surface is raised only when it is above the page (sheet, menu, reader pane). Lists, tables and figures sit on the paper with spacing and rules |
| Dark board | the first redesign used a dark band inside a light page | Not allowed (redesign: random dark section). One background tone per theme |
| Monospace | frontend-design lists mono for small labels as a tell; landing-page-design allows Geist Mono for numeric UI | Mono only for figure columns, never for labels |
| Landing page structure | landing-page-design part A (offer, CTA, FAQ, tagline reveal) | Does not apply: this is a private reading tool, not a landing page. Part B rules apply |
| Numbered markers | redesign likes structure, frontend-design allows numbers only for sequences | Only the calendar timeline is a sequence. No 01 / 02 section numbers |
| Badges | "New" pills are generic | Plain words in the accent colour, no pill |
| Texture and images | redesign suggests grain or photos for empty sections | No decoration. Empty states get words and a next step |
| Copy | | No hyphens or em dashes in copy, no middle dot separators, no all caps labels, sentence case, no arrow glyphs appended to links |

## Data and privacy rules

- Every figure comes from a named data source (NSE, Moneycontrol, Business Insider, CoinGecko, ECB via
  Frankfurter, Forex Factory, the Federal Reserve). The AI writes words only, and every AI point cites story ids.
- All published JSON is encrypted with the site password (scripts/lock.py). Never publish plain data, never
  commit the password, a Gemini key or a Telegram token, and never print them in logs.
- The browser keeps a non extractable key in IndexedDB, never the password itself.
- Text from feeds is escaped before it reaches innerHTML.
- No third party requests from the page: fonts and icons are local, and the Content Security Policy blocks
  everything else.

## Checks before shipping

1. Build into a copy of the repository in a scratch folder with a test password. Never copy test files into
   site/data/briefings, which is tracked.
2. Screenshot at 390, 720 and 1440 px wide, light and dark, with reduced motion on for full page shots.
3. No sideways scroll, no console errors, no empty section without words.
4. axe scan with zero violations; keyboard path from the skip link through the nav, headlines and lists; a headline tap must open that story.
5. Look at each screenshot and ask whether it could be any other news site. If yes, fix that part.
