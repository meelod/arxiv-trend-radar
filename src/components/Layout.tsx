import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ThemeToggle } from './ThemeToggle';
import { listBriefings } from '../lib/data';
import { mediumDate } from '../lib/dates';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `relative py-1 transition-colors ${
    isActive
      ? 'text-stone-900 dark:text-stone-50 font-medium after:absolute after:left-0 after:right-0 after:-bottom-[1px] after:h-[2px] after:bg-accent-500'
      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
  }`;

const SITE = 'https://radar.meelodwaheed.com';
const TITLES: Record<string, string> = {
  '/': 'arxiv radar: daily briefings of new arXiv papers',
  '/trends': 'Research trends on arXiv · arxiv radar',
  '/bookmarks': 'Bookmarks · arxiv radar',
  '/info': 'How it works · arxiv radar',
};

/** Title and preferred address for search engines. Topic pages set their own title once loaded. */
function usePageMeta() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = TITLES[pathname] ?? 'arxiv radar';
    let el = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!el) {
      el = document.createElement('link');
      el.rel = 'canonical';
      document.head.appendChild(el);
    }
    el.href = SITE + (pathname === '/topics' ? '/topics/ai-policy' : pathname);
  }, [pathname]);
}

export function Layout({ children }: { children: React.ReactNode }) {
  usePageMeta();
  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-20 border-b border-stone-200/70 dark:border-stone-800/70 bg-paper/80 dark:bg-ink/80 backdrop-blur-md">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-3">
          <Link to="/" className="group flex items-center gap-2 shrink-0">
            <span
              aria-hidden
              className="inline-block w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-accent-500 group-hover:bg-accent-400 transition-colors"
            />
            <span className="font-serif text-[16px] sm:text-[18px] font-semibold tracking-tight text-stone-900 dark:text-stone-50">
              arxiv<span className="text-accent-500">·</span>radar
            </span>
          </Link>
          <nav className="flex items-center gap-2 sm:gap-6 text-[12px] sm:text-sm">
            <NavLink to="/" end className={linkClass}>Daily</NavLink>
            <NavLink to="/trends" className={linkClass}>Trends</NavLink>
            <NavLink to="/topics" className={linkClass}>Topics</NavLink>
            <NavLink to="/bookmarks" className={linkClass}>
              <span className="sm:hidden">Saved</span>
              <span className="hidden sm:inline">Bookmarks</span>
            </NavLink>
            <NavLink to="/info" className={linkClass}>Info</NavLink>
            <span className="hidden sm:inline-block w-px h-4 bg-stone-300 dark:bg-stone-700" />
            <ThemeToggle />
          </nav>
        </div>
      </header>
      <main className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 py-8 sm:py-10">{children}</main>
      <Footer />
    </div>
  );
}

function Footer() {
  const [latest, setLatest] = useState<string | null>(null);
  useEffect(() => {
    listBriefings()
      .then((files) => {
        if (files[0]) setLatest(files[0].replace('.json', ''));
      })
      .catch(() => { /* silent — footer is non-critical */ });
  }, []);

  return (
    <footer className="border-t border-stone-200/70 dark:border-stone-800/70 mt-16">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 text-[13px] text-stone-600 dark:text-stone-400 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <a
            href="https://github.com/meelod/arxiv-trend-radar"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-stone-800 dark:hover:text-stone-200 transition-colors"
          >
            github.com/meelod/arxiv-trend-radar
          </a>
          {latest && (
            <>
              <span aria-hidden className="w-px h-3 bg-stone-300 dark:bg-stone-700" />
              <span>
                Last briefing {mediumDate(latest)}
              </span>
            </>
          )}
        </div>
        <span className="text-stone-600 dark:text-stone-400">
          Sorted by software. Read the paper before relying on it.
        </span>
      </div>
    </footer>
  );
}
