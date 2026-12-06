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

**The page follows the reader's trading day in IST.** Everything is arranged around where the day is now.

- **Session rail (the one memorable element).** A 24 hour IST strip at the top. It shows the Asia, India,
  Europe and US sessions as bands, a magenta dot for now, and pins for today's timed events (RBI, Fed, US
  CPI, results). Spend the page's boldness here and keep everything else quiet.
- **Modes.** The lead changes with the clock: before the bell (GIFT Nifty, Wall Street, crude, rupee),
  market open (Nifty, Bank Nifty, VIX, breadth), after the close (close, FII and DII flows, sectors),
  weekend or holiday (the week's change and the week ahead).
- **Desk note.** Two or three sentences built in the browser from the numbers, never by the AI, saying what
  matters right now. Cause and effect words like "usually" or "could" when a link is standard economics.
- **The reader's own order.** Sections follow how the reader described their day: last session, what to
  expect today, sentiment and flows, companies, government with RBI and SEBI, world and bullion,
  currencies, the calendar.

## Page map

- **Header:** logo, update time, Lock. A bell links to Alerts on phones.
- **The day:** mode heading (the only gradient), the countdown line, the session rail, today's timed events.
- **Nav:** Today, Calendar, Rupee, Prices, News, Alerts. A floating bar on wide screens, a bottom tab bar
  under 1024 px (Alerts moves to the header bell there).
- **Today:** six lead figures that change with the mode, the desk note, then the briefing in side headed
  parts: last session, what to expect, cause and effect, sentiment and flows, companies, government with
  RBI and SEBI, world and bullion, the rupee, coming up. The briefing picker sits in the briefing header.
- **Calendar:** grouped by week and day, filters, SME IPOs hidden unless asked.
- **Rupee:** rupees per unit, coloured from the rupee's side (red means the rupee lost ground).
- **Alerts:** Telegram status, pairing code and setup steps. Pairing codes exist only inside the encrypted data.
- **Lock:** show password, Caps Lock warning, plain error, and forgiveness for spacing and capital slips.

## Tokens

Colour comes from Indian banknotes: the lavender of the ₹100 note for the rail band, the magenta of the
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
| Up | #0B7A3A | #4ADE80 |
| Down | #C42323 | #FF7B7B |

Dark backgrounds use only the approved set (#000000, #181818, #1F1F1F, #272727, #313131, #131209).

**Type.** Poppins (drawn in Ahmedabad by Indian Type Foundry) for all words and for standalone figures.
Geist Mono only where figures sit in columns or on the rail clock, because Poppins has no tabular digits.
Both are self hosted in site/fonts. Sizes and weights come from the named text styles (heading-N,
title-N, body-N, caption-N) on the Tailwind type scale. No italics, nothing above semibold.

**Space and shape.** Spacing tokens 0, 2, 4, 8, 12, 16, 24, 32, 40, 48, 64, 80, 96. Tailwind radii, with the
nested radius formula. Radius follows hierarchy: the rail and sheets are rounded, lists and tables are not
boxed at all.

## Where the skills disagree, and what wins here

Order: the reader's own words, then this file, then landing-page-design part B and the redesign skill's
design values for concrete numbers, then frontend-design for direction, then dataviz for charts, then
ux-copy and accessibility-review.

| Topic | Conflict | Decision for News Desk |
|---|---|---|
| Scroll reveals | landing-page-design and redesign describe section reveals; frontend-design calls fade and slide on every section a generated look | The reader said the page looked generated, so their words win. One orchestrated moment only: the rail bands draw in and the now dot settles on load. Motion that answers an action (menu, sheet, expand) stays. Every motion uses cubic-bezier(.22,1,.36,1), 500ms for movement, 300ms for colour |
| Hero heading gradient | landing-page-design B5 asks for it; frontend-design warns about decorative accents | Keep B5 exactly as written, on the mode heading only (#000→#666 light, #FFF→#9B9B9B dark). Nothing else gets a gradient |
| Cards | landing pages often use cards; frontend-design and redesign call the uniform card kit generic | No card grids. A surface is raised only when it is above the page (sheet, menu, reader pane). Lists, tables and figures sit on the paper with spacing and rules |
| Dark board | the first redesign used a dark band inside a light page | Not allowed (redesign: random dark section). One background tone per theme |
| Monospace | frontend-design lists mono for small labels as a tell; landing-page-design allows Geist Mono for numeric UI | Mono only for figure columns and the rail clock, never for labels |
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
4. axe scan with zero violations; keyboard path from the skip link through the rail, nav and lists.
5. Look at each screenshot and ask whether it could be any other news site. If yes, fix that part.
