"""Everything you might want to change lives in this file.

To add a news source: add a line to FEEDS with a short id, the source name,
the RSS link and the section it belongs to. To remove one, delete its line.
"""

# ---------------------------------------------------------------------------
# AI models, chosen by how hard the job is (free tier limits from Google AI Studio):
#   Gemini 4 Hydrogen      20 requests a day   the strongest; kept for the briefing
#   Gemini 3.8 Flash       20 requests a day   second choice when Hydrogen is busy or used up
#   Gemini 3.5 Flash Lite 500 requests a day   fast; does the bulk summarising
# Each list is tried in order: when a model is busy (503) or out of quota (429),
# the next one is used. If you ever turn on billing in Google AI Studio you can
# put "gemini-4-carbon" first in BRIEF_MODELS for an even stronger briefing.
# ---------------------------------------------------------------------------
# The briefing: the one hard reasoning step, written twice a day.
BRIEF_MODELS = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"]
# Story explainers: about 32 stories in 3 batches per briefing. Never Hydrogen,
# so its 20 a day stay free for the briefing; 3.8 Flash only if Flash Lite is down.
EXPLAIN_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"]
MODELS = BRIEF_MODELS   # used when a caller does not choose

# Times (India time) after which the briefings are written.
MORNING_AFTER = (7, 0)     # 7:00 AM IST, before the 9:15 market open
EVENING_AFTER = (16, 0)    # 4:00 PM IST, after the 3:30 close

# ---------------------------------------------------------------------------
# Sections, in the order they appear on the page.
# ---------------------------------------------------------------------------
SECTIONS = [
    {"id": "markets",       "title": "Markets",                 "explain": 5},
    {"id": "economy",       "title": "Economy & Policy",        "explain": 5},
    {"id": "companies",     "title": "Companies",               "explain": 4},
    {"id": "startups",      "title": "Startups & Billionaires", "explain": 3},
    {"id": "world",         "title": "World & Geopolitics",     "explain": 5},
    {"id": "global",        "title": "Global Economy",          "explain": 3},
    {"id": "commodities",   "title": "Commodities & Bullion",   "explain": 3},
    {"id": "india",         "title": "India",                   "explain": 2},
    {"id": "tech",          "title": "Tech & Science",          "explain": 2},
    {"id": "sports",        "title": "Sports",                  "explain": 0},
    {"id": "entertainment", "title": "Entertainment",           "explain": 0},
]

# id, source name, RSS link, section
FEEDS = [
    # Indian markets
    ("et_markets",   "Economic Times", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", "markets"),
    ("et_stocks",    "Economic Times", "https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms", "markets"),
    ("mint_markets", "Mint",           "https://www.livemint.com/rss/markets", "markets"),
    ("bl_markets",   "BusinessLine",   "https://www.thehindubusinessline.com/markets/feeder/default.rss", "markets"),
    # Economy, government, regulators
    ("et_economy",   "Economic Times", "https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms", "economy"),
    ("et_policy",    "Economic Times", "https://economictimes.indiatimes.com/news/economy/policy/rssfeeds/1106944246.cms", "economy"),
    ("mint_economy", "Mint",           "https://www.livemint.com/rss/economy", "economy"),
    ("bl_economy",   "BusinessLine",   "https://www.thehindubusinessline.com/economy/feeder/default.rss", "economy"),
    ("rbi",          "RBI",            "https://www.rbi.org.in/pressreleases_rss.xml", "economy"),
    # RBI's own site often refuses cloud servers such as GitHub's (error 418),
    # so RBI news also comes from two banking desks, RBI stories only.
    ("bl_rbi",       "BusinessLine",   "https://www.thehindubusinessline.com/money-and-banking/feeder/default.rss", "economy"),
    ("et_rbi",       "Economic Times", "https://economictimes.indiatimes.com/industry/banking/finance/rssfeeds/13358259.cms", "economy"),
    ("sebi",         "SEBI",           "https://www.sebi.gov.in/sebirss.xml", "economy"),
    # Companies
    ("et_industry",  "Economic Times", "https://economictimes.indiatimes.com/industry/rssfeeds/13352306.cms", "companies"),
    ("et_corp",      "Economic Times", "https://economictimes.indiatimes.com/news/company/corporate-trends/rssfeeds/2143429.cms", "companies"),
    ("mint_companies", "Mint",         "https://www.livemint.com/rss/companies", "companies"),
    ("bl_companies", "BusinessLine",   "https://www.thehindubusinessline.com/companies/feeder/default.rss", "companies"),
    # Startups
    ("et_startups",  "Economic Times", "https://economictimes.indiatimes.com/tech/startups/rssfeeds/78570540.cms", "startups"),
    ("inc42",        "Inc42",          "https://inc42.com/feed/", "startups"),
    ("yourstory",    "YourStory",      "https://yourstory.com/feed", "startups"),
    # World
    ("et_world",     "Economic Times", "https://economictimes.indiatimes.com/news/international/world-news/rssfeeds/858478126.cms", "world"),
    ("bbc_world",    "BBC",            "https://feeds.bbci.co.uk/news/world/rss.xml", "world"),
    ("bbc_asia",     "BBC",            "https://feeds.bbci.co.uk/news/world/asia/rss.xml", "world"),
    ("bbc_europe",   "BBC",            "https://feeds.bbci.co.uk/news/world/europe/rss.xml", "world"),
    ("bbc_me",       "BBC",            "https://feeds.bbci.co.uk/news/world/middle_east/rss.xml", "world"),
    ("bbc_us",       "BBC",            "https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml", "world"),
    ("aljazeera",    "Al Jazeera",     "https://www.aljazeera.com/xml/rss/all.xml", "world"),
    ("dw",           "DW",             "https://rss.dw.com/rdf/rss-en-all", "world"),
    ("france24",     "France 24",      "https://www.france24.com/en/rss", "world"),
    ("moscowtimes",  "Moscow Times",   "https://www.themoscowtimes.com/rss/news", "world"),
    ("scmp_china",   "SCMP",           "https://www.scmp.com/rss/4/feed", "world"),
    ("japantimes",   "Japan Times",    "https://www.japantimes.co.jp/feed/", "world"),
    ("wsj_world",    "WSJ",            "https://feeds.content.dowjones.io/public/rss/RSSWorldNews", "world"),
    ("bl_world",     "BusinessLine",   "https://www.thehindubusinessline.com/news/world/feeder/default.rss", "world"),
    # Global economy
    ("bbc_business", "BBC",            "https://feeds.bbci.co.uk/news/business/rss.xml", "global"),
    ("dw_biz",       "DW",             "https://rss.dw.com/rdf/rss-en-bus", "global"),
    ("scmp_economy", "SCMP",           "https://www.scmp.com/rss/92/feed", "global"),
    ("wsj_markets",  "WSJ",            "https://feeds.content.dowjones.io/public/rss/RSSMarketsMain", "global"),
    ("wsj_econ",     "WSJ",            "https://feeds.content.dowjones.io/public/rss/socialeconomyfeed", "global"),
    ("marketwatch",  "MarketWatch",    "https://feeds.content.dowjones.io/public/rss/mw_topstories", "global"),
    ("ft_world",     "Financial Times", "https://www.ft.com/world?format=rss", "global"),
    ("investing_econ", "Investing.com", "https://www.investing.com/rss/news_14.rss", "global"),
    ("fortune",      "Fortune",        "https://fortune.com/feed/", "global"),
    # Commodities and bullion
    ("et_commod",    "Economic Times", "https://economictimes.indiatimes.com/markets/commodities/rssfeeds/1808152121.cms", "commodities"),
    ("bl_commod",    "BusinessLine",   "https://www.thehindubusinessline.com/markets/commodities/feeder/default.rss", "commodities"),
    ("bl_gold",      "BusinessLine",   "https://www.thehindubusinessline.com/markets/gold/feeder/default.rss", "commodities"),
    ("mining_gold",  "Mining.com",     "https://www.mining.com/commodity/gold/feed/", "commodities"),
    ("oilprice",     "OilPrice.com",   "https://oilprice.com/rss/main", "commodities"),
    ("investing_commod", "Investing.com", "https://www.investing.com/rss/news_11.rss", "commodities"),
    # India (party politics is filtered out)
    ("et_india",     "Economic Times", "https://economictimes.indiatimes.com/news/india/rssfeeds/81582957.cms", "india"),
    ("hindu_national", "The Hindu",    "https://www.thehindu.com/news/national/feeder/default.rss", "india"),
    ("mint_news",    "Mint",           "https://www.livemint.com/rss/news", "india"),
    # Tech and science
    ("et_tech",      "Economic Times", "https://economictimes.indiatimes.com/tech/rssfeeds/13357270.cms", "tech"),
    ("mint_tech",    "Mint",           "https://www.livemint.com/rss/technology", "tech"),
    ("bbc_tech",     "BBC",            "https://feeds.bbci.co.uk/news/technology/rss.xml", "tech"),
    ("ars",          "Ars Technica",   "https://feeds.arstechnica.com/arstechnica/index", "tech"),
    ("verge",        "The Verge",      "https://www.theverge.com/rss/index.xml", "tech"),
    ("et_science",   "Economic Times", "https://economictimes.indiatimes.com/news/science/rssfeeds/39872847.cms", "tech"),
    ("sciencedaily", "ScienceDaily",   "https://www.sciencedaily.com/rss/top/science.xml", "tech"),
    # Sports
    ("cricinfo",     "ESPNcricinfo",   "https://www.espncricinfo.com/rss/content/story/feeds/0.xml", "sports"),
    ("bbc_sport",    "BBC Sport",      "https://feeds.bbci.co.uk/sport/rss.xml", "sports"),
    ("et_sports",    "Economic Times", "https://economictimes.indiatimes.com/news/sports/rssfeeds/26407562.cms", "sports"),
    # Entertainment
    ("ht_ent",       "Hindustan Times", "https://www.hindustantimes.com/feeds/rss/entertainment/rssfeed.xml", "entertainment"),
    ("variety",      "Variety",        "https://variety.com/feed/", "entertainment"),
]

# ET's top stories feed is not a section of its own. A story that also
# appears there gets ranked higher.
IMPORTANCE_FEEDS = [
    ("et_top", "Economic Times", "https://economictimes.indiatimes.com/rssfeedstopstories.cms"),
]

# How old a story can be (hours) before it drops off the page. The page shows today and yesterday
# (India time), so this reaches back to midnight at the start of yesterday.
MAX_AGE_HOURS = 50
MAX_AGE_HOURS_SLOW = 96            # for RBI and SEBI, which publish less often
SLOW_FEEDS = {"rbi", "sebi"}

# Sports stories that arrive through world or India feeds move to Sports.
# Words are matched whole, in the headline only. Words with common other meanings
# (coach, marathon, boxing, US Open, hat-trick, grand slam) are left out on purpose.
SPORTS_WORDS = [
    "cricket", "cricketer", "football", "footballer", "soccer", "premier league", "champions league", "la liga",
    "serie a", "bundesliga", "fifa", "uefa", "world cup", "olympic", "olympics", "paralympic", "paralympics",
    "tennis", "wimbledon", "australian open", "french open", "formula one", "formula 1", "grand prix",
    "nba", "nfl", "mlb", "nhl", "ipl", "test match", "odi", "t20", "rugby", "athletics", "goalkeeper",
    "midfielder", "transfer window", "semi-final", "quarter-final", "match report",
]

# Feeds that keep only the stories whose headline names one of these.
ONLY_IF_TITLE_HAS = {
    "bl_rbi": ["rbi", "reserve bank"],
    "et_rbi": ["rbi", "reserve bank"],
}
# Sites that sometimes refuse servers. A refusal is logged as "skip", not FAIL.
OFTEN_REFUSED = {"rbi": "RBI news still comes in through bl_rbi and et_rbi"}
MAX_PER_SECTION = 40               # per section and per day: up to 40 from today and 40 from yesterday

# ---------------------------------------------------------------------------
# Indian party politics filter. Applied to Indian sections only, so world
# news about the US Congress or foreign elections stays.
# Government policy (budget, RBI, tax, schemes) is kept.
# ---------------------------------------------------------------------------
INDIA_SECTIONS = {"markets", "economy", "companies", "startups", "india", "tech"}
POLITICS_WORDS = [
    "bjp", "congress", "aap", "tmc", "trinamool", "shiv sena", "ncp", "dmk", "aiadmk",
    "jd(u)", "jdu", "rjd", "samajwadi", "bsp", "cpi(m)", "cpi-m", "ysrcp", "tdp", "brs",
    "election", "elections", "poll", "polls", "bypoll", "bypolls", "exit poll", "lok sabha",
    "rajya sabha", "assembly polls", "mla", "mlas", "rahul gandhi", "sonia gandhi",
    "priyanka gandhi", "kharge", "kejriwal", "mamata", "owaisi", "yogi adityanath",
    "opposition", "political rally", "election rally", "roadshow", "manifesto", "nitin nabin",
    "voters", "india bloc", "nda allies", "nda alliance", "campaign trail", "seat-sharing",
    "seat sharing", "speaker om birla", "parliament session", "walkout", "uproar",
]

# Party and election politics from other countries. Applied to world sections.
# Geopolitics (wars, diplomacy, trade, sanctions, central banks) is kept.
WORLD_SECTIONS = {"world", "global"}
WORLD_POLITICS_WORDS = [
    "election", "elections", "electoral", "poll", "polls", "pollster", "campaign trail", "democrats",
    "republicans", "gop", "primary election", "primaries", "ballot", "voters", "midterm", "midterms",
    "labour party", "conservative party", "tory", "tories", "opposition leader", "presidential race",
    "senate race", "impeachment", "re-election", "reelection", "coalition talks", "polling",
    "democratic party", "democratic leader", "democratic senator", "republican party", "republican leader",
    "senate majority leader", "senate minority leader", "senator", "senators", "congressman", "congresswoman",
    "house speaker", "speaker of the house", "far right", "far-right", "far left", "far-left", "populist party",
    "le pen", "national rally", "afd", "reform uk", "farage", "schumer", "mcconnell", "party leader",
    "leadership race", "leadership contest", "no-confidence", "no confidence vote", "snap vote",
]

# Low-value items dropped everywhere.
JUNK_WORDS = ["horoscope", "wordle", "crossword", "quiz", "sudoku", "photos:", "in pics", "lottery result"]

# Stories about billionaires, founders and summits are also listed under
# Startups & Billionaires, wherever they came from.
BILLIONAIRE_WORDS = [
    "billionaire", "billionaires", "richest", "net worth", "ambani", "adani", "musk",
    "bezos", "zuckerberg", "buffett", "arnault", "tata sons", "birla", "premji",
    "shiv nadar", "founder", "co-founder", "summit", "davos", "family office",
]

# Stories about these go to Commodities & Bullion even if they came from a
# markets or world feed.
COMMODITY_WORDS = [
    "gold", "silver", "bullion", "crude", "brent", "wti", "oil price", "oil prices", "opec", "opec+",
    "copper", "aluminium", "aluminum", "natural gas", "lng", "mcx", "comex", "commodity", "commodities",
    "zinc", "nickel", "iron ore", "steel prices", "wheat", "palm oil", "sugar prices",
]

# When the same link shows up in two feeds, the more specific section wins.
SECTION_PRIORITY = ["commodities", "startups", "economy", "companies", "global", "world", "markets",
                    "tech", "india", "sports", "entertainment"]

# Stock-tip listicles are kept but ranked lower.
LISTICLE_WORDS = ["stocks to buy", "stock to buy", "penny stocks", "shares to buy", "stock picks", "buy or sell",
                  "stocks to watch", "multibagger", "best stocks", "top picks", "target price", "better stock",
                  "which is better", "gold rate today", "today's gold rate", "today’s gold rate", "gold rate in",
                  "silver rate today", "petrol price today", "diesel price today", "first look", "box office collection"]

# Paywalled sites: no full text available, so they are not picked for explainers.
PAYWALLED = {"WSJ", "Financial Times", "MarketWatch"}

# Country tags for world news. The page lets you filter by them.
COUNTRIES = {
    "United States": ["u.s.", "united states", "america", "american", "washington", "trump", "white house", "pentagon", "federal reserve", "wall street", "senate", "congress"],
    "China": ["china", "chinese", "beijing", "xi jinping", "shanghai", "hong kong", "taiwan"],
    "Russia & Ukraine": ["russia", "russian", "moscow", "kremlin", "putin", "ukraine", "ukrainian", "kyiv", "zelensky"],
    "Europe": ["europe", "european", "brussels", "germany", "german", "france", "french", "italy", "spain", "britain", "british", "london", "nato", "ecb"],
    "Middle East": ["israel", "gaza", "hamas", "iran", "tehran", "saudi", "uae", "qatar", "yemen", "houthi", "syria", "lebanon", "hezbollah", "iraq", "strait of hormuz", "opec"],
    "Japan & Korea": ["japan", "japanese", "tokyo", "korea", "korean", "seoul", "pyongyang"],
    "South Asia": ["pakistan", "bangladesh", "sri lanka", "nepal", "afghanistan", "maldives", "bhutan"],
    "Africa & Latin America": ["africa", "nigeria", "kenya", "egypt", "ethiopia", "brazil", "mexico", "argentina", "venezuela", "chile", "colombia"],
}

# Short tags that only count in capitals (so "us" in "join us" is ignored).
COUNTRY_CAPS = {"US": "United States", "Fed": "United States", "UK": "Europe", "EU": "Europe"}
