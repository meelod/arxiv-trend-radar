import { Link } from 'react-router-dom';
import { SectionHead } from '../components/PaperRow';

const link = 'text-accent-500 dark:text-accent-300 hover:underline underline-offset-2';
const REPO = 'https://github.com/meelod/arxiv-trend-radar';

const Section = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) => (
  <section id={id} className="scroll-mt-24">
    <SectionHead title={title} />
    <div className="mt-4 text-[16px] leading-[1.7] text-stone-700 dark:text-stone-300 space-y-3 max-w-[68ch]">{children}</div>
  </section>
);

export default function Info() {
  return (
    <div className="space-y-12">
      <header>
        <h1 className="h-display text-[32px] sm:text-[44px]">How this works</h1>
        <p className="mt-3 text-[17px] leading-[1.65] text-stone-800 dark:text-stone-200 max-w-[62ch]">
          This site reads the new papers on arXiv, picks out the ones that match a set of interests, and tracks which
          topics are growing. Software does the sorting. No AI model writes the text.
        </p>
      </header>

      <Section id="dates" title="Dates and updates">
        <p>In each calendar, bold days have something to open. On Trends you pick a whole week.</p>
        <ul className="list-disc pl-5 space-y-2">
          <li><b>Daily and Topics</b> update Monday to Saturday, from 02:00 UTC. arXiv announces papers on weekdays, so expect up to five briefings a week and fewer around holidays.</li>
          <li><b>Trends</b> updates on Sundays, from 14:00 UTC. Each report is titled with the week it closes.</li>
          <li>A paper&apos;s date is the day arXiv announced it. For papers from July 27 to December 25, 2026, it was worked out afterward from the paper&apos;s arXiv number and can be a few days early.</li>
          <li>Before July 27, 2026, the daily files also include older papers that were revised that day. Trends leaves those out.</li>
          <li>If a run fails, the next one fills in the missing days.</li>
        </ul>
      </Section>

      <Section id="daily" title="Daily">
        <p>
          <b>Top picks</b> are the papers whose titles and abstracts are closest in meaning to a short{' '}
          <a href={`${REPO}/blob/main/interests.txt`} target="_blank" rel="noopener noreferrer" className={link}>list of interests</a>,
          best match first. Each pick names the interest it matched, and no more than three come from any one. <b>Also worth a look</b> is the next
          set in the same ranking.
        </p>
        <p>
          <b>AI policy</b> shows more of that day&apos;s papers from the AI policy topic. <b>What the day was about</b> groups
          related papers and names each group after its most distinctive phrases, so some names read awkwardly.
        </p>
        <p>
          The text under a title is quoted from the abstract: what the authors say they did, and a result if they
          give one. <b>Every paper</b> lists the full day, unfiltered.
        </p>
      </Section>

      <Section id="topics" title="Topics">
        <p>
          <Link to="/topics/ai-policy" className={link}>Topics</Link> keeps a running reading list for each subject,
          grouped by day. A paper is included when its abstract is close in meaning to the topic and uses the
          topic&apos;s vocabulary, or when one of those signals is very strong. Areas such as &ldquo;Regulation and
          law&rdquo; come from keywords.
        </p>
        <p>
          <b>University</b> shows the people and papers from one place, such as MIT. Affiliations come from{' '}
          <a href="https://openalex.org" target="_blank" rel="noopener noreferrer" className={link}>OpenAlex</a>, which reads them
          off the papers automatically. Some papers have none, new ones can take weeks to appear, and a few matches are
          wrong, so confirm a person&apos;s university before you contact them.
        </p>
        <p>
          Expect a few misfits and a few misses. This covers arXiv only, and most law reviews, think-tank reports and
          policy journals are not on it. The rules are in{' '}
          <a href={`${REPO}/blob/main/pipeline/topics.json`} target="_blank" rel="noopener noreferrer" className={link}>topics.json</a>.
        </p>
      </Section>

      <Section id="trends" title="Trends">
        <p>
          Every Sunday, the last 90 days of papers are sorted into 60 topics by meaning, and each topic&apos;s papers are
          counted for every day of the past six months. You choose the period, and the page compares it with the time
          just before:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li><b>Week</b>: against the four weeks before.</li>
          <li><b>Month</b>: the last four weeks against the eight before.</li>
          <li><b>3 months</b>: against the three months before.</li>
        </ul>
        <p>
          <b>&ldquo;41% more than its usual share of arXiv&rdquo;</b> means this. If a topic had 2% of all papers earlier and arXiv
          published 16,000 in your period, you would expect 320 papers. 451 is 41% more. Comparing shares means a holiday
          week does not make every topic look like it is shrinking.
        </p>
        <p>
          The list shows up to 12 topics that grew most clearly, fastest first. A single week is noisy, so a small topic
          can jump by chance. Trust a trend more when it also shows up over a month. The topics themselves are the same
          whichever period you pick; only the counts, order and papers change.
        </p>
      </Section>

      <Section id="older" title="Older reports">
        <p>
          Briefings up to July 24, 2026 and trend reports up to July 19, 2026 were written by OpenAI models. Those reports
          include an analysis of companies, gaps and risks that came partly from the model&apos;s memory, so check any claim
          before using it.
        </p>
        <p>
          They used 20 larger topics and compared raw paper counts. Their growth figures cannot be compared with newer
          ones.
        </p>
      </Section>

      <Section id="saving" title="Bookmarks and read papers">
        <p>
          The star saves a paper to <Link to="/bookmarks" className={link}>Bookmarks</Link>. The check marks it as read,
          and &ldquo;Hide read&rdquo; removes those from the lists on Daily and Topics. Both are stored in this browser
          only, so they do not follow you to another device, and clearing site data erases them.
        </p>
      </Section>

      <Section id="built" title="How it is built">
        <p>
          Python scripts run on GitHub Actions. A small open-source model, <code>bge-small-en-v1.5</code>, turns each
          title and abstract into numbers that can be compared by meaning, and scikit-learn does the grouping. Citation
          counts come from Semantic Scholar and affiliations from OpenAlex. The site is React on Vercel. Nothing uses a paid API.
        </p>
        <p>
          <a href={REPO} target="_blank" rel="noopener noreferrer" className={link}>Source on GitHub</a>. It is public to
          read, but not licensed for reuse.
        </p>
      </Section>
    </div>
  );
}
