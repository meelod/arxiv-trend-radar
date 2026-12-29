# arxiv-trend-radar

![arxiv-trend-radar](docs/hero.png)

Live: [radar.meelodwaheed.com](https://radar.meelodwaheed.com)

A pipeline that ingests the daily arXiv firehose across 15 categories, ranks it against a set of interests, keeps running reading lists by topic (AI policy first), and once a week clusters the last 90 days of papers to show **which research directions are gaining ground**.

It runs by itself on GitHub Actions, calls no paid APIs, and ships as a static site with no backend.

## What it produces

- **Daily briefing**: top picks ranked against the interests in [`interests.txt`](./interests.txt), the day's themes, and the full feed.
- **Topics**: searchable reading lists for AI policy, AI safety, inference, agents, robotics, retrieval and markets. AI policy is split into sub-areas such as regulation, audits and standards, geopolitics, and jobs. Type a university, such as MIT, to see its people and papers in any topic.
- **Trends**: 60 topics, rebuilt every Sunday, ranked by how far their output exceeds what their earlier share of arXiv predicts. Pick a week, a month or three months; the comparison happens in the browser from daily counts stored in each report.

## How it works

No text on the site is written by a language model. Labels are phrases that occur in the papers, descriptions are sentences quoted from abstracts, and everything else is a count. The same input always gives the same output.

### Daily

1. **Fetch** (`pipeline/fetch.py`): arXiv's OAI-PMH bulk-metadata channel. Papers are filed under the day they were first announced. A run covers every day since the newest one on disk, so a failed run is filled in by the next.
2. **Embed** (`pipeline/embed.py`): title + abstract through `bge-small-en-v1.5` (384 dimensions, MIT licence) on CPU, stored as int8. A normal day takes a minute or two on a free runner.
3. **Brief** (`pipeline/daily_brief.py`): each line of `interests.txt` is embedded separately. A paper's score is how many standard deviations it sits above the day's average on its closest interest. Themes come from clustering the day's papers.
4. **Topics** (`pipeline/topics.py`): a paper joins a topic when its embedding is close to the topic's descriptions and its text uses the topic's vocabulary, or when either signal is very strong. The rules are in `pipeline/topics.json`; edit that file to add or tune a topic.

### Weekly

`pipeline/trends.py` reuses the vectors on disk:

- **KMeans (k=60)** over the 90-day corpus, started from last week's centers so that a group keeps its identity from week to week.
- **Names** from the phrases most over-represented in each group (`pipeline/text.py`).
- **Daily counts** for every topic over the last 183 days. Older papers are assigned to the nearest topic center.
- **Growth** as a share of arXiv: a week against the 4 before, 4 weeks against the 8 before, and 13 weeks against the 13 before (`src/lib/periods.ts`). Shares cancel out holidays and conference deadlines.
- **Ranking by surge**: the excess over the expected count, in standard deviations. A large group needs a real shift to rank, and a tiny one cannot win on noise.
- **Rising vocabulary**: phrases used far more than the prior 8 weeks predict, in at least two groups.

### Details worth knowing

- **Revised papers.** OAI-PMH dates a record by its last change, so a naive backfill files a July paper revised in October under October. The fetcher uses the submission date for those.
- **Citations.** Semantic Scholar's batch endpoint (cached on disk, 7-day TTL) adds citation counts. If it is down, the run carries on without them.
- **Universities.** OpenAlex says which institution each author belongs to (`pipeline/institutions.py`). It covers about 79% of the papers in the topics, and papers from the last 60 days with none are looked up again daily.
- **Loud failures.** If papers are missing vectors, the briefing and trends steps fail instead of publishing a thin report.

### Before July 26, 2026

Briefings and reports up to that point used OpenAI embeddings and were written by `gpt-4o-mini` and `gpt-5.4`, including a research-industry gap analysis per cluster. They are kept as they were. The new trends series starts fresh because the two methods are not comparable.

## Stack

| Layer | Choice |
|---|---|
| Ingestion | Python, arXiv OAI-PMH (`requests`, stdlib XML) |
| Embeddings | `bge-small-en-v1.5` via `fastembed` (ONNX, CPU) |
| Clustering and phrases | scikit-learn, NumPy |
| Citations | Semantic Scholar batch API |
| Universities | OpenAlex API |
| Storage | JSONL/JSON/NPZ on `main`, served as static assets |
| Orchestration | GitHub Actions cron (daily / weekly / manual backfill) |
| Frontend | React 18 + TypeScript + Vite + Tailwind, installable PWA |
| Hosting | Vercel (static, auto-deploy on push) |

## Run it locally

```bash
pip install -r requirements.txt
cp .env.example .env        # edit CATEGORIES; interests are in interests.txt
python pipeline/fetch.py --daily
python pipeline/embed.py
python pipeline/daily_brief.py
python pipeline/topics.py
python pipeline/trends.py --catch-up
```

## PWA (Install + Offline)

This app is installable and works offline for pages/data you already opened.

- `public/manifest.webmanifest` defines install metadata and icons.
- `public/sw.js` handles caching:
  - app shell: network-first with cache fallback
  - `/data/*`: stale-while-revalidate
  - icons/images: cache-first
- service worker registration is in [`src/main.tsx`](./src/main.tsx) and only runs in production builds.

### Install

- iOS Safari: Share -> Add to Home Screen
- Android Chrome: browser menu -> Install app / Add to Home screen
- Desktop Chrome/Edge: Install icon in address bar

### Local verification

```bash
npm install
npm run build
npm run preview
```

Open the preview URL, load Daily/Trends once, then go offline in DevTools and refresh. The app shell and previously viewed data should still render.

If you change service-worker behavior, bump `VERSION` in [`public/sw.js`](./public/sw.js) to force a new cache namespace.

## License

All rights reserved. You may read this code, but not reuse or modify it, and not use it to train AI models. See [LICENSE](./LICENSE).
