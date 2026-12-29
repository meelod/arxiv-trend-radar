import { Link } from 'react-router-dom';

const Section = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) => (
  <section id={id} className="space-y-4 scroll-mt-24">
    <h2 className="font-serif font-semibold text-[24px] leading-tight tracking-tight border-b border-stone-200 dark:border-stone-800 pb-3 text-stone-900 dark:text-stone-50">{title}</h2>
    <div className="text-stone-700 dark:text-stone-300 leading-[1.7] space-y-3 text-[15px]">{children}</div>
  </section>
);

const Q = ({ q, children }: { q: string; children: React.ReactNode }) => (
  <div>
    <p className="font-semibold text-stone-900 dark:text-stone-100 mb-1">{q}</p>
    <div className="text-stone-700 dark:text-stone-300">{children}</div>
  </div>
);

export default function Info() {
  return (
    <div className="space-y-10 max-w-3xl">
      <header className="space-y-3">
        <span className="eyebrow">Info</span>
        <h1 className="h-display text-[40px] sm:text-[48px]">How this works</h1>
        <p className="text-stone-600 dark:text-stone-400 mt-2 text-[15px] leading-relaxed max-w-[58ch]">
          Reference for the abbreviations, scores, and visualizations on the site.
        </p>
      </header>

      {/* Quick nav */}
      <nav className="card text-sm">
        <p className="eyebrow mb-3">Jump to</p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-y-1 gap-x-4">
          <li><a href="#daily" className="text-accent-500 hover:underline">Daily briefing</a></li>
          <li><a href="#picks" className="text-accent-500 hover:underline">Top picks ranking</a></li>
          <li><a href="#themes" className="text-accent-500 hover:underline">Themes vs. picks</a></li>
          <li><a href="#topics" className="text-accent-500 hover:underline">Topics</a></li>
          <li><a href="#trends" className="text-accent-500 hover:underline">Weekly trends</a></li>
          <li><a href="#growth" className="text-accent-500 hover:underline">Growth ratio (×N)</a></li>
          <li><a href="#status" className="text-accent-500 hover:underline">NEW / GROWING / STABLE / SHRINKING</a></li>
          <li><a href="#sparkline" className="text-accent-500 hover:underline">Cluster sparklines</a></li>
          <li><a href="#colors" className="text-accent-500 hover:underline">Category color stripes</a></li>
          <li><a href="#confidence" className="text-accent-500 hover:underline">Confidence tag</a></li>
          <li><a href="#bookmarks" className="text-accent-500 hover:underline">Bookmarks &amp; read state</a></li>
          <li><a href="#hide-read" className="text-accent-500 hover:underline">Hide-read filter</a></li>
          <li><a href="#cadence" className="text-accent-500 hover:underline">Update cadence</a></li>
          <li><a href="#stack" className="text-accent-500 hover:underline">Stack &amp; cost</a></li>
        </ul>
      </nav>

      <Section id="daily" title="What's on the Daily page">
        <p>
          Each morning a pipeline ingests the last 24 hours of arXiv submissions across 15 categories
          (machine learning, NLP, computer vision, robotics, security, hardware architecture, distributed
          computing, databases, software engineering, information retrieval, neural & evolutionary computing,
          multi-agent systems, computers and society, signal processing, and quantitative trading), then sorts
          them into one briefing.
        </p>
        <p>
          The briefing has four parts:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li><b>Headline and overview</b>: what the day&apos;s papers concentrate on, in counts.</li>
          <li><b>Top picks</b>: up to 8 papers ranked against the configured interests.</li>
          <li><b>Themes</b>: up to 5 groups of related papers.</li>
          <li><b>Worth noting</b>: up to 8 more papers from the same ranking.</li>
        </ul>
      </Section>

      <Section id="picks" title="How top picks are ranked">
        <Q q="Nothing is written or judged by an LLM.">
          <p>
            Each paper&apos;s title and abstract is turned into an embedding by a small open-source model
            (<code>bge-small-en-v1.5</code>). So is each line of the configured interests. A paper&apos;s score is how
            far it stands out from the rest of the day&apos;s papers on its closest interest, with at most three picks
            per interest and near-duplicates skipped.
          </p>
          <p className="mt-3">
            The description under each pick is quoted from the abstract: the sentence where the authors say what they
            did, plus a result if they report one.
          </p>
        </Q>
        <Q q="The relevance bars (1-10).">
          <p>
            <b>10</b> means about four standard deviations above that day&apos;s average for the interest, <b>8</b> about
            three. The score is relative to the day, so a quiet day can still have a 9.
          </p>
        </Q>
        <p className="text-stone-500 dark:text-stone-400 text-sm italic">
          Briefings up to July 24, 2026 were ranked and written by <code>gpt-4o-mini</code>.
        </p>
      </Section>

      <Section id="themes" title="Themes vs. top picks vs. worth noting">
        <p>
          <b>Themes</b> describe the day: its papers are clustered by meaning, and the largest tight groups are named
          after their most distinctive phrases.
        </p>
        <p>
          <b>Top picks</b> are personal: the papers closest to the configured interests.
        </p>
        <p>
          <b>Worth noting</b> is the next set of papers in the same ranking.
        </p>
      </Section>

      <Section id="topics" title="Topics">
        <p>
          <Link to="/topics/ai-policy" className="text-accent-500 hover:underline">Topics</Link>{' '}
          keeps a running reading list per subject, with AI policy first. A paper joins a topic when its abstract is
          close in meaning to the topic&apos;s description and uses its vocabulary, or when either signal is very strong.
          Sub-areas such as &ldquo;Regulation and law&rdquo; come from keywords, and a paper can have up to three.
        </p>
        <p>
          The rules live in{' '}
          <a
            href="https://github.com/meelod/arxiv-trend-radar/blob/main/pipeline/topics.json"
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-500 hover:underline"
          >
            pipeline/topics.json
          </a>
          . This covers arXiv only: most law reviews, think-tank reports and policy journals are not on it.
        </p>
      </Section>

      <Section id="trends" title="Weekly trends">
        <p>
          Every Sunday a separate job takes the last 90 days of papers and runs:
        </p>
        <ol className="list-decimal pl-5 space-y-1">
          <li>KMeans clustering on the embeddings into 60 groups, starting from last week&apos;s groups so topics keep their identity.</li>
          <li>Names from the phrases most over-represented in each group.</li>
          <li>Growth: each group&apos;s share of arXiv in the last 4 weeks against the prior 8.</li>
          <li>Ranking by surge, meaning how far recent output exceeds what the earlier share predicts. The top 12 are shown.</li>
          <li>Rising vocabulary: phrases used far more often than before, across at least two groups.</li>
        </ol>
        <p>
          Each group also shows how many of its abstracts mention deployment or release code, next to the figure for
          all papers. That is a rough stand-in for how close the work is to use.
        </p>
        <p className="text-stone-500 dark:text-stone-400 text-sm italic">
          Reports up to July 19, 2026 used 20 groups and a written gap analysis by <code>gpt-5.4</code>. The two kinds of
          report are not comparable, so the July 26 report starts a new series.
        </p>
      </Section>

      <Section id="growth" title="Growth ratio (the &lsquo;growth ×N&rsquo; pill)">
        <p>
          <b>Recent output against what the group&apos;s earlier share of arXiv predicts.</b> If a group had 2% of all
          papers in the prior 8 weeks and arXiv published 16,000 in the last 4, the expected number is 320. At 480
          papers, growth is ×1.5.
        </p>
        <p>
          Using shares instead of raw counts means a holiday week or a conference deadline does not make every group
          look like it is shrinking or booming.
        </p>
        <p className="text-stone-500 dark:text-stone-400 text-sm italic">
          Reports up to July 19, 2026 used raw counts: (last 4 weeks + 1) / (prior 8 weeks / 2 + 1).
        </p>
      </Section>

      <Section id="status" title="Status tags: NEW / GROWING / STABLE / SHRINKING">
        <ul className="list-disc pl-5 space-y-1">
          <li><b>NEW</b>: most of the group&apos;s papers would have belonged to other groups last week.</li>
          <li><b>GROWING</b>: growth of ×1.2 or more.</li>
          <li><b>STABLE</b>: between ×0.8 and ×1.2.</li>
          <li><b>SHRINKING</b>: ×0.8 or less.</li>
          <li><b>DROPPED</b>: shown last week, outside the top 12 this week.</li>
        </ul>
        <p className="text-stone-500 dark:text-stone-400 text-sm italic">
          In reports up to July 19, 2026, status compared a cluster&apos;s total size with the week before.
        </p>
      </Section>

      <Section id="sparkline" title="Cluster sparklines (the tiny bar charts)">
        <p>
          The mini bar chart in each cluster's header is a <b>12-week histogram of paper counts</b> for that
          cluster. Each bar is one calendar week, the height is the number of papers from that week that
          ended up in this cluster. The leftmost bar is 12 weeks ago; the rightmost is the current week.
        </p>
        <p>
          The shape tells you more than the <code>growth ×</code> number does — a steady climb looks
          different from a recent spike, even if both have the same growth ratio.
        </p>
        <p>
          Color matches the status tag: blue (new), amber (growing), gray (stable), red (shrinking).
        </p>
      </Section>

      <Section id="colors" title="Category color stripes">
        <p>
          Each paper card and cluster card gets a colored left border based on its primary arXiv category.
          Helps with visual scanning when many cards are stacked. The mapping isn't load-bearing — it's just
          for orientation. Hover a category pill to see the human-readable name.
        </p>
        <ul className="list-disc pl-5 space-y-0.5">
          <li>Blue / purple — AI / ML / NLP / vision (cs.LG, cs.AI, cs.CL, cs.CV, cs.NE)</li>
          <li>Amber / orange — hardware, systems, infra (cs.AR, cs.DC, cs.DB, cs.PF)</li>
          <li>Green — robotics, control (cs.RO, cs.SY)</li>
          <li>Red — security, cryptography (cs.CR)</li>
          <li>Teal — software engineering (cs.SE)</li>
          <li>Cyan — search, retrieval, information theory (cs.IR, cs.IT)</li>
          <li>Sky — signal processing, audio, EE (eess.*)</li>
          <li>Rose — quantitative finance (q-fin.*)</li>
        </ul>
      </Section>

      <Section id="confidence" title="Confidence tag (older reports)">
        <p>
          Reports up to July 19, 2026 carry a LOW, MEDIUM or HIGH tag. It was the LLM&apos;s own rating of the gap
          analysis it had just written, so treat it as directional at best. Newer reports have no gap analysis and no
          confidence tag.
        </p>
      </Section>

      <Section id="bookmarks" title="Bookmarks &amp; read state">
        <p>
          The star and check icons next to each pick let you save papers to read later or mark them done.
          Both states are stored in <b>your browser's localStorage</b> — they survive refreshes but are
          per-device, per-browser. Visit{' '}
          <Link to="/bookmarks" className="text-accent-500 hover:underline">/bookmarks</Link>{' '}
          to see everything you've starred.
        </p>
        <p>
          Clearing browser site data resets both. There is no server-side account.
        </p>
      </Section>

      <Section id="hide-read" title="The 'Hide read' checkbox">
        <p>
          When checked, papers you've marked as read are filtered out of the daily lists. <b>This is
          visual only.</b> The pipeline does not know what you've read, so tomorrow's briefing won't skip
          papers based on read state.
        </p>
      </Section>

      <Section id="cadence" title="Update cadence">
        <ul className="list-disc pl-5 space-y-1">
          <li><b>Daily briefing and topics:</b> Monday to Saturday at 02:00 UTC. arXiv announces new papers Monday to Friday, so there are five briefings a week.</li>
          <li><b>Weekly trends:</b> Sundays at 14:00 UTC.</li>
        </ul>
        <p>
          Each run also fills in anything an earlier run missed.
        </p>
      </Section>

      <Section id="stack" title="Stack &amp; cost">
        <p>
          Python on GitHub Actions, <code>bge-small-en-v1.5</code> embeddings on CPU, scikit-learn for clustering,
          citation counts from Semantic Scholar, and React + TypeScript + Vite + Tailwind on Vercel. No paid APIs.
        </p>
        <p>
          Source:{' '}
          <a
            href="https://github.com/meelod/arxiv-trend-radar"
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-500 hover:underline"
          >
            github.com/meelod/arxiv-trend-radar
          </a>
          .
        </p>
      </Section>
    </div>
  );
}
