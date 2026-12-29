"""Weekly trend report from embeddings, counts and the abstracts themselves.

No LLM. The last 90 days of papers are clustered into topics, each named after
its most distinctive phrases. The report stores how many papers every topic had
on each of the last 183 days, and the site compares whichever period the reader
picks (a week, a month, three months, any dates) with the time before it.

    python pipeline/trends.py                          today's report
    python pipeline/trends.py --report-date 2026-09-06
    python pipeline/trends.py --catch-up               every missed Sunday, then stop

Reads  data/papers/*.jsonl, data/vectors/*.npz, data/trends/state/*.npz
Writes data/trends/{date}.json, data/trends/state/{date}.npz, trends-list.txt
"""
from __future__ import annotations

import argparse
import glob
import json
import multiprocessing
import os
import re
import shutil
import sys
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple

import numpy as np
from sklearn.cluster import KMeans
from threadpoolctl import threadpool_limits

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from pipeline import text as tx
from pipeline.embed import RETENTION_DAYS, VECTORS_DIR, date_from_path, load_vectors, read_papers
from pipeline.fetch import id_key, id_month

MODEL_NAME = "bge-small-en-v1.5 (no LLM)"
WINDOW_DAYS = 90
RECENT_DAYS = 28
PRIOR_DAYS = 84
COUNT_DAYS = 183  # three months, and the three before them to compare with
N_CLUSTERS = 60
MIN_SIZE = 30
KEEP_STATES = 4


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------

def is_new_paper(pid: str, day: str) -> bool:
    """False for older papers that were only revised that day, which files before July 27, 2026 include."""
    key = id_key(pid)
    return key is not None and date.fromisoformat(day) <= id_month(key)[1]


class Corpus:
    """Papers and vectors, read once and sliced per report date."""

    def __init__(self, papers_dir: str, vectors_dir: str, start: date, end: date):
        self.papers: List[dict] = []
        vecs = []
        self.missing = Counter()
        self.total = Counter()
        seen = set()
        for path in sorted(glob.glob(os.path.join(papers_dir, "*.jsonl"))):
            ds = date_from_path(path)
            d = date.fromisoformat(ds)
            if start - timedelta(days=45) <= d < start:  # so the first days do not count papers announced just before
                seen.update(p["id"] for p in read_papers(path) if p.get("id") and is_new_paper(p["id"], ds))
            if not (start <= d <= end):
                continue
            day_vecs = load_vectors(os.path.join(vectors_dir, f"{ds}.npz"))
            for p in read_papers(path):
                pid = p.get("id")
                if not pid or pid in seen or not is_new_paper(pid, ds):
                    continue
                self.total[ds] += 1
                if pid not in day_vecs:
                    self.missing[ds] += 1
                    continue
                seen.add(pid)
                p["_date"] = ds
                self.papers.append(p)
                vecs.append(day_vecs[pid])
        self.vecs = np.stack(vecs) if vecs else np.zeros((0, 384), dtype=np.float32)
        self.days = np.array([date.fromisoformat(p["_date"]).toordinal() for p in self.papers])

    def window(self, end: date, days: int) -> np.ndarray:
        """Papers from the `days` days up to and including `end`."""
        e = end.toordinal()
        return np.flatnonzero((self.days <= e) & (self.days > e - days))


# ---------------------------------------------------------------------------
# Clustering with continuity
# ---------------------------------------------------------------------------

def load_state(state_dir: str, before: date) -> Optional[dict]:
    dated = [p for p in sorted(glob.glob(os.path.join(state_dir, "*.npz"))) if date_from_path(p) < before.isoformat()]
    if not dated:
        return None
    with np.load(dated[-1], allow_pickle=False) as z:
        return {"date": date_from_path(dated[-1]), "centers": z["centers"]}


def save_state(state_dir: str, ds: str, centers: np.ndarray) -> None:
    os.makedirs(state_dir, exist_ok=True)
    np.savez_compressed(os.path.join(state_dir, f"{ds}.npz"), centers=centers)
    for old in sorted(glob.glob(os.path.join(state_dir, "*.npz")))[:-KEEP_STATES]:
        os.remove(old)


def unit(x: np.ndarray) -> np.ndarray:
    return x / (np.linalg.norm(x, axis=1, keepdims=True) + 1e-9)


def cluster(vecs: np.ndarray, state: Optional[dict]) -> Tuple[np.ndarray, np.ndarray]:
    """Return (centers, mean). Starting from last week's centers keeps topic N
    the same topic from week to week."""
    mean = vecs.mean(axis=0)
    x = unit(vecs - mean)
    k = min(N_CLUSTERS, max(2, len(x) // 20))
    if state is not None and len(state["centers"]) == k:
        km = KMeans(n_clusters=k, init=state["centers"], n_init=1, max_iter=100).fit(x)
    else:
        km = KMeans(n_clusters=k, random_state=42, n_init=4).fit(x)
    return km.cluster_centers_.astype(np.float32), mean


def assign(x: np.ndarray, centers: np.ndarray) -> np.ndarray:
    """Nearest center for each row, the same rule KMeans uses."""
    return (x @ centers.T - 0.5 * (centers ** 2).sum(axis=1)).argmax(axis=1)


# ---------------------------------------------------------------------------
# Signals that need no judgement
# ---------------------------------------------------------------------------

_CODE = re.compile(r"github\.com|gitlab\.com|huggingface\.co|\b(?:code|weights|dataset)\b[^.]{0,60}\b(?:available|released?|open[- ]sourced?)\b", re.I)
_BENCH = re.compile(r"\b(?:benchmark|survey|systematic review|literature review)\b", re.I)
_DEPLOY = re.compile(r"\b(?:in production|deployed|deployment|industrial|commercial|enterprise|practitioners?)\b", re.I)


def shares(papers: List[dict]) -> Dict[str, float]:
    n = max(len(papers), 1)
    blobs = [f"{p.get('summary') or ''} {p.get('comment') or ''}" for p in papers]
    return {
        "code": sum(bool(_CODE.search(b)) for b in blobs) / n,
        "benchmark": sum(bool(_BENCH.search(p.get("title") or "")) for p in papers) / n,
        "deployment": sum(bool(_DEPLOY.search(b)) for b in blobs) / n,
    }


def maturity_text(own: Dict[str, float], corpus: Dict[str, float]) -> str:
    pct = lambda v: f"{round(100 * v)}%"
    return (f"{pct(own['deployment'])} of abstracts mention deployment or industry use (all papers: {pct(corpus['deployment'])}). "
            f"{pct(own['code'])} release code, weights or data (all: {pct(corpus['code'])}). "
            f"{pct(own['benchmark'])} are benchmarks or surveys (all: {pct(corpus['benchmark'])}).")


def rising_terms(X, terms, mask: np.ndarray, recent: np.ndarray, prior: np.ndarray, texts: List[str], n: int = 5) -> List[dict]:
    """Phrases used at least 1.5x more than expected. Single words are skipped: they are mostly filler."""
    r_all, p_all = int((mask & recent).sum()), int((mask & prior).sum())
    if r_all < 20 or p_all < 20:
        return []
    r = np.asarray(X[mask & recent].sum(axis=0)).ravel()
    p = np.asarray(X[mask & prior].sum(axis=0)).ravel()
    expected = p * r_all / p_all
    z = (r - expected) / np.sqrt(expected + 1)
    z[(r < 8) | (r < 1.5 * expected)] = 0
    order = [i for i in z.argsort()[::-1][:400] if z[i] > 2 and " " in terms[i] and terms[i] not in tx.GENERIC][:60]
    by_term = {str(terms[i]): i for i in order}
    picked = tx.pick_phrases(list(by_term), texts, n)
    out = []
    for s in picked:
        i = by_term.get(s) if s in by_term else by_term.get(s.lower())
        if i is None:
            continue
        out.append({"term": s, "recent": int(r[i]), "prior_4wk": round(float(p[i]) * RECENT_DAYS / (PRIOR_DAYS - RECENT_DAYS), 1),
                    "ratio": round(float((r[i] + 1) / (expected[i] + 1)), 1), "z": round(float(z[i]), 1)})
    return out


# ---------------------------------------------------------------------------
# Report
# ---------------------------------------------------------------------------

def pick_papers(near: np.ndarray, days: np.ndarray, end: int) -> List[int]:
    """The most central papers of every week, more of them for recent weeks, so any period has some to show."""
    left = Counter()
    out = []
    for i in near:
        week = (end - int(days[i])) // 7
        cap = 5 if week < 4 else 3 if week < 13 else 1
        if left[week] < cap:
            left[week] += 1
            out.append(int(i))
    return out


def build_report(corpus: Corpus, end: date, centers: np.ndarray, mean: np.ndarray, previous: Optional[str]) -> dict:
    e = end.toordinal()
    sel = corpus.window(end, COUNT_DAYS)
    first = max(e - COUNT_DAYS + 1, int(corpus.days[sel].min()))
    all_days = corpus.days[sel]
    all_x = unit(corpus.vecs[sel] - mean)
    all_labels = assign(all_x, centers)
    n_days = e - first + 1

    # Names and phrases come from the 90 days the topics were built from.
    win = all_days > e - WINDOW_DAYS
    papers = [corpus.papers[i] for i in sel[win]]
    days, labels = all_days[win], all_labels[win]
    recent = days > e - RECENT_DAYS
    prior = (days > e - PRIOR_DAYS) & ~recent
    texts = [tx.doc_text(p) for p in papers]
    X = (vec := tx.make_vectorizer(len(papers))).fit_transform(texts)
    terms = vec.get_feature_names_out()
    cands = tx.distinctive_terms(X, terms, labels)
    corpus_shares = shares(papers)

    names: List[str] = []
    phrases_by: Dict[int, List[str]] = {}
    for c in range(len(centers)):
        idx = np.flatnonzero(labels == c)
        phrases_by[c] = tx.label_phrases(cands.get(c, []), [texts[i] for i in idx[:: max(1, len(idx) // 400)]], 6)
        names.append(tx.make_label(phrases_by[c]))
    # Two topics can end up with the same leading phrases; keep names unique.
    count = Counter(names)
    for c, nm in enumerate(names):
        if count[nm] > 1 and len(phrases_by[c]) > 2:
            names[c] = f"{nm} ({phrases_by[c][2]})"

    topics, index = [], {}
    for c in range(len(centers)):
        idx = np.flatnonzero(labels == c)
        if len(idx) < MIN_SIZE:
            continue
        everyone = np.flatnonzero(all_labels == c)
        near = everyone[(all_x[everyone] @ centers[c]).argsort()[::-1]]
        chosen = pick_papers(near, all_days, e)
        for i in chosen:
            p = corpus.papers[sel[i]]
            index[p["id"]] = _entry(p)
        topics.append({
            "id": c,
            "label": names[c],
            "keywords": phrases_by[c],
            "counts": np.bincount(all_days[everyone] - first, minlength=n_days).tolist(),
            "papers": [corpus.papers[sel[i]]["id"] for i in chosen],
            "rising_terms": rising_terms(X, terms, labels == c, recent, prior, [texts[i] for i in idx if recent[i]]),
            "maturity": maturity_text(shares([papers[i] for i in idx]), corpus_shares),
        })

    return {
        "report_date": end.isoformat(),
        "previous_report_date": previous,
        "first_day": date.fromordinal(first).isoformat(),
        "window_days": WINDOW_DAYS,
        "paper_count": len(papers),
        "model": MODEL_NAME,
        "totals": np.bincount(all_days - first, minlength=n_days).tolist(),
        "topics": topics,
        "phrases": new_phrases(X, terms, texts, labels, names, recent, prior),
        "paper_index": index,
    }


def new_phrases(X, terms, texts: List[str], labels: np.ndarray, names: List[str], recent: np.ndarray, prior: np.ndarray, n: int = 6) -> List[dict]:
    """Phrases rising across the whole of arXiv, in at least two topics."""
    out: List[dict] = []
    covered: List[np.ndarray] = []
    col = {str(t): j for j, t in enumerate(terms)}
    recent_texts = [texts[i] for i in np.flatnonzero(recent)]
    for t in rising_terms(X, terms, np.ones(len(texts), dtype=bool), recent, prior, recent_texts, 14):
        j = col.get(t["term"], col.get(t["term"].lower()))
        if j is None:
            continue
        users = np.flatnonzero(np.asarray(X[:, j].todense()).ravel().astype(bool) & recent)
        if any(len(np.intersect1d(users, u)) > 0.5 * len(users) for u in covered):
            continue  # another name for something already listed
        homes = Counter(int(labels[i]) for i in users)
        spread = [c for c, m in homes.most_common() if m >= max(2, 0.08 * len(users))]
        if len(spread) < 2:
            continue
        covered.append(users)
        out.append({"term": tx.sentence_case(t["term"]), "recent": t["recent"], "prior_4wk": t["prior_4wk"],
                    "topics": [names[c] for c in spread[:3]]})
        if len(out) == n:
            break
    return out


def _entry(p: dict) -> dict:
    authors = p.get("authors", [])
    return {"title": tx.clean(p.get("title") or ""), "authors": authors[:3], "n_authors": len(authors),
            "date": p["_date"], "categories": p.get("categories", [])[:1]}


def refresh_lists(out_dir: str) -> None:
    dated = sorted(os.path.basename(p) for p in glob.glob(os.path.join(out_dir, "*.json")) if not p.endswith("latest.json"))
    with open(os.path.join(out_dir, "trends-list.txt"), "w") as f:
        f.writelines(n + "\n" for n in dated)
    if dated:
        shutil.copyfile(os.path.join(out_dir, dated[-1]), os.path.join(out_dir, "latest.json"))


def run_jobs(fn, jobs: list, n: int):
    if n <= 1 or len(jobs) < 2:
        yield from map(fn, jobs)
        return
    # Forked workers share the loaded papers instead of each getting a copy.
    global _job
    _job = lambda i: fn(jobs[i])
    with multiprocessing.get_context("fork").Pool(n, initializer=threadpool_limits, initargs=(1,)) as pool:
        yield from pool.imap(_call, range(len(jobs)))


def _call(i: int) -> str:
    return _job(i)


def missed_sundays(out_dir: str, since: date, today: date) -> List[date]:
    d, out = since + timedelta(days=(6 - since.weekday()) % 7), []
    while d <= today:
        if not os.path.exists(os.path.join(out_dir, f"{d.isoformat()}.json")):
            out.append(d)
        d += timedelta(days=7)
    return out


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--papers-dir", default="data/papers")
    p.add_argument("--vectors-dir", default=VECTORS_DIR)
    p.add_argument("--out-dir", default="data/trends")
    p.add_argument("--report-date", help="YYYY-MM-DD; defaults to today UTC")
    p.add_argument("--catch-up", action="store_true", help="write every missed Sunday report, oldest first")
    p.add_argument("--since", help="with --catch-up, how far back to look (YYYY-MM-DD)")
    p.add_argument("--jobs", type=int, default=1, help="reports to write at once when catching up")
    args = p.parse_args()

    today = datetime.now(timezone.utc).date()
    if args.catch_up:
        since = date.fromisoformat(args.since) if args.since else today - timedelta(days=30)
        ends = missed_sundays(args.out_dir, since, today)
    else:
        ends = [date.fromisoformat(args.report_date) if args.report_date else today]
    if not ends:
        print("no missed reports", file=sys.stderr)
        return

    corpus = Corpus(args.papers_dir, args.vectors_dir, ends[0] - timedelta(days=COUNT_DAYS), ends[-1])
    state_dir = os.path.join(args.out_dir, "state")
    os.makedirs(args.out_dir, exist_ok=True)

    # Topics carry over from one week to the next, so find them in order. Writing the reports can then run in parallel.
    todo = []
    state = load_state(state_dir, ends[0])
    for end in ends:
        ds = end.isoformat()
        window = [(end - timedelta(days=i)).isoformat() for i in range(WINDOW_DAYS)]
        total, missing = sum(corpus.total[d] for d in window), sum(corpus.missing[d] for d in window)
        if total < 500:
            print(f"{ds}: only {total} papers in the window, skipped", file=sys.stderr)
            continue
        if missing > 0.05 * total:
            print(f"{ds}: ERROR {missing} of {total} papers have no vector; run pipeline/embed.py first", file=sys.stderr)
            sys.exit(1)
        centers, mean = cluster(corpus.vecs[corpus.window(end, WINDOW_DAYS)], state)
        todo.append((end, centers, mean, state["date"] if state else None))
        state = {"date": ds, "centers": centers}
        save_state(state_dir, ds, centers)

    def write(job) -> str:
        end, centers, mean, previous = job
        report = build_report(corpus, end, centers, mean, previous)
        with open(os.path.join(args.out_dir, f"{end.isoformat()}.json"), "w") as f:
            json.dump(report, f, ensure_ascii=False, separators=(",", ":"))
        return f"{end.isoformat()}: {report['paper_count']} papers, {len(report['topics'])} topics"

    for line in run_jobs(write, todo, args.jobs):
        print(line, file=sys.stderr, flush=True)
    refresh_lists(args.out_dir)
    if not todo:
        sys.exit("no report written")


if __name__ == "__main__":
    main()
