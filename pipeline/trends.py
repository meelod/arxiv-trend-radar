"""Weekly trend report from embeddings, counts and the abstracts themselves.

No LLM. The last 90 days of papers are clustered, each cluster is named after
its most distinctive phrases, and clusters are ranked by how far their recent
output exceeds what their earlier share of arXiv would predict.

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
import os
import re
import shutil
import sys
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple

import numpy as np
from sklearn.cluster import KMeans

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from pipeline import text as tx
from pipeline.citations import enrich_paper_index
from pipeline.embed import RETENTION_DAYS, VECTORS_DIR, date_from_path, load_vectors, read_papers

MODEL_NAME = "bge-small-en-v1.5 (no LLM)"
WINDOW_DAYS = 90
RECENT_DAYS = 28
PRIOR_DAYS = 84
N_CLUSTERS = 60
N_SHOWN = 12
MIN_OVERLAP = 0.5
KEEP_STATES = 4


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------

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
            if not (start <= date.fromisoformat(ds) <= end):
                continue
            day_vecs = load_vectors(os.path.join(vectors_dir, f"{ds}.npz"))
            for p in read_papers(path):
                pid = p.get("id")
                if not pid or pid in seen:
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

    def window(self, end: date) -> np.ndarray:
        e = end.toordinal()
        return np.flatnonzero((self.days <= e) & (self.days >= e - WINDOW_DAYS))


# ---------------------------------------------------------------------------
# Clustering with continuity
# ---------------------------------------------------------------------------

def load_state(state_dir: str, before: date) -> Optional[dict]:
    dated = [p for p in sorted(glob.glob(os.path.join(state_dir, "*.npz"))) if date_from_path(p) < before.isoformat()]
    if not dated:
        return None
    with np.load(dated[-1], allow_pickle=False) as z:
        return {"date": date_from_path(dated[-1]), "mean": z["mean"], "centers": z["centers"],
                "labels": z["labels"].tolist(), "shown": z["shown"].tolist(), "sizes": z["sizes"].tolist()}


def save_state(state_dir: str, ds: str, **arrays) -> None:
    os.makedirs(state_dir, exist_ok=True)
    np.savez_compressed(os.path.join(state_dir, f"{ds}.npz"), **arrays)
    for old in sorted(glob.glob(os.path.join(state_dir, "*.npz")))[:-KEEP_STATES]:
        os.remove(old)


def cluster(vecs: np.ndarray, state: Optional[dict]) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Return (labels, centers, mean, is_new).

    Starting KMeans from last week's centers keeps cluster N the same topic
    from week to week. A cluster counts as new when most of its papers would
    have belonged to other clusters under last week's centers.
    """
    mean = vecs.mean(axis=0)
    x = vecs - mean
    x /= np.linalg.norm(x, axis=1, keepdims=True) + 1e-9
    k = min(N_CLUSTERS, max(2, len(x) // 20))
    if state is not None and len(state["centers"]) == k:
        km = KMeans(n_clusters=k, init=state["centers"], n_init=1, max_iter=100).fit(x)
        before = (x @ (state["centers"] / (np.linalg.norm(state["centers"], axis=1, keepdims=True) + 1e-9)).T).argmax(axis=1)
        is_new = np.array([np.mean(before[km.labels_ == c] == c) < MIN_OVERLAP if (km.labels_ == c).any() else False
                           for c in range(k)])
    else:
        km = KMeans(n_clusters=k, random_state=42, n_init=4).fit(x)
        is_new = np.zeros(k, dtype=bool)
    return km.labels_, km.cluster_centers_.astype(np.float32), mean, is_new


def growth(recent: int, prior: int, recent_all: int, prior_all: int) -> Tuple[float, float]:
    """(ratio, surge) of a group's recent share of arXiv against its earlier share.

    Shares, not raw counts, so holidays and conference deadlines cancel out.
    surge is the excess over expectation in standard deviations.
    """
    expected = prior * recent_all / max(prior_all, 1)
    ratio = (recent + 1) / (expected + 1)
    return ratio, (recent - expected) / np.sqrt(expected + 1)


def status_for(ratio: float, new: bool) -> str:
    if new:
        return "new"
    return "growing" if ratio >= 1.2 else "shrinking" if ratio <= 0.8 else "stable"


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

def build_report(corpus: Corpus, end: date, state: Optional[dict], citations: bool) -> Tuple[dict, dict]:
    ds = end.isoformat()
    sel = corpus.window(end)
    papers = [corpus.papers[i] for i in sel]
    vecs, days = corpus.vecs[sel], corpus.days[sel]
    e = end.toordinal()
    recent = days > e - RECENT_DAYS
    prior = (days > e - PRIOR_DAYS) & ~recent

    labels, centers, mean, is_new = cluster(vecs, state)
    texts = [tx.doc_text(p) for p in papers]
    vec = tx.make_vectorizer(len(papers))
    X = vec.fit_transform(texts)
    terms = vec.get_feature_names_out()
    cands = tx.distinctive_terms(X, terms, labels)
    x = vecs - mean
    x /= np.linalg.norm(x, axis=1, keepdims=True) + 1e-9

    r_all, p_all = int(recent.sum()), int(prior.sum())
    corpus_shares = shares(papers)
    names: List[str] = []
    phrases_by: Dict[int, List[str]] = {}
    rows = []
    for c in range(len(centers)):
        mask = labels == c
        idx = np.flatnonzero(mask)
        sample = [texts[i] for i in idx[:: max(1, len(idx) // 400)]]
        phrases = tx.label_phrases(cands.get(c, []), sample, 6)
        phrases_by[c] = phrases
        names.append(tx.make_label(phrases))
        r, p = int((mask & recent).sum()), int((mask & prior).sum())
        ratio, surge = growth(r, p, r_all, p_all)
        rows.append({"c": c, "idx": idx, "recent": r, "prior": p, "ratio": ratio, "surge": surge})

    # Two clusters can end up with the same leading phrases; keep names unique.
    count = Counter(names)
    for c, nm in enumerate(names):
        if count[nm] > 1 and len(phrases_by[c]) > 2:
            names[c] = f"{nm} ({phrases_by[c][2]})"

    shown = sorted((r for r in rows if len(r["idx"]) >= 30), key=lambda r: -r["surge"])[:N_SHOWN]
    clusters = []
    for r in shown:
        c, idx = r["c"], r["idx"]
        near = idx[(x[idx] @ centers[c]).argsort()[::-1]]
        # Lead with recent papers: the report is about what is happening now.
        rep = [i for i in near[: max(40, len(near) // 5)] if recent[i]][:8] or list(near[:8])
        members = [papers[i] for i in idx]
        cats = Counter((p.get("categories") or ["?"])[0] for p in members).most_common(3)
        rising = rising_terms(X, terms, labels == c, recent, prior, [texts[i] for i in idx if recent[i]])
        lead = papers[rep[0]]
        quote = tx.contribution(lead.get("summary") or "", 260)
        ratio = round(r["ratio"], 2)
        expected = r["prior"] * r_all / max(p_all, 1)
        why = (f"{r['recent']:,} papers in the last four weeks. Its earlier share of arXiv predicts about {expected:,.0f}, "
               f"so output is {'up' if ratio >= 1 else 'down'} {abs(ratio - 1) * 100:.0f}%.")
        if rising:
            why += " Rising inside this group: " + ", ".join(f"{t['term']} (×{t['ratio']})" for t in rising) + "."
        clusters.append({
            "cluster_id": c,
            "label": names[c],
            "one_line": f"{len(idx):,} papers on {tx.join_and(phrases_by[c][:4])}, mostly in {tx.join_and([a for a, _ in cats])}.",
            "existing_landscape": "", "research_industry_gap": "", "risks": "", "confidence": "",
            "why_now": why,
            "maturity": maturity_text(shares(members), corpus_shares),
            "lead_quote": {"paper_id": lead["id"], "text": quote} if quote else None,
            "rising_terms": rising,
            "size": int(len(idx)),
            "growth_ratio": ratio,
            "score": round(float(r["surge"]), 2),
            "keywords": phrases_by[c],
            "sample_paper_ids": [papers[i]["id"] for i in rep],
            "all_paper_ids": [p["id"] for p in members],
            "status": status_for(r["ratio"], bool(is_new[c])),
            "delta_pct": round((r["ratio"] - 1) * 100, 1),
            "matched_prev_label": state["labels"][c] if state and not is_new[c] and c < len(state["labels"]) else None,
            "centroid": [round(float(v), 4) for v in centers[c]],
        })

    shown_ids = {r["c"] for r in shown}
    dropped = []
    if state:
        for c in state["shown"]:
            if c not in shown_ids:
                dropped.append({"label": state["labels"][c], "size": int(state["sizes"][c]), "one_line": None})

    # Vocabulary rising across the whole corpus, tied to the clusters it shows up in.
    patterns = []
    covered: List[np.ndarray] = []
    everything = np.ones(len(papers), dtype=bool)
    recent_texts = [texts[i] for i in np.flatnonzero(recent)]
    col = {str(t): j for j, t in enumerate(terms)}
    for t in rising_terms(X, terms, everything, recent, prior, recent_texts, 14):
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
        patterns.append({
            "name": tx.sentence_case(t["term"]),
            "summary": (f"“{t['term']}” appears in {t['recent']} papers from the last four weeks, against about {t['prior_4wk']:g} per four weeks before "
                        f"(×{t['ratio']} after adjusting for volume). It shows up mainly in {tx.join_and([names[c] for c in spread[:3]])}."),
            "cluster_ids": [c for c in spread if c in shown_ids],
        })
        if len(patterns) == 6:
            break

    fading = [names[r["c"]] for r in sorted(rows, key=lambda r: r["surge"])[:3]]
    overview = (f"{len(papers):,} papers from the last {WINDOW_DAYS} days fall into {len(centers)} topics. "
                f"Relative to arXiv as a whole, the strongest gains this month are in {tx.join_and([c['label'] for c in clusters[:3]])}. "
                f"The largest losses of share are in {tx.join_and(fading)}.")
    if patterns:
        overview += f" Fastest-rising vocabulary: {tx.join_and([p['name'] for p in patterns[:4]])}."

    # Only what the page reads: full metadata for sample papers, date + authors for the rest.
    samples = {i for c in clusters for i in c["sample_paper_ids"]}
    member_ids = {i for c in clusters for i in c["all_paper_ids"]}
    by_id = {p["id"]: p for p in papers if p["id"] in member_ids}
    index = {pid: _entry(p, pid in samples) for pid, p in by_id.items()}
    if citations:
        try:
            enrich_paper_index(index)
        except Exception as ex:  # citation counts are a bonus, not a requirement
            print(f"  citations: skipped ({ex})", file=sys.stderr)
    for c in clusters:
        add_citation_stats(c, index, by_id)
    for meta in index.values():
        meta.pop("s2_authors", None)

    report = {
        "report_date": ds,
        "previous_report_date": state["date"] if state else None,
        "window_days": WINDOW_DAYS,
        "paper_count": len(papers),
        "cluster_count": len(centers),
        "language": "English",
        "model": MODEL_NAME,
        "overview": overview,
        "macro_patterns": patterns,
        "clusters": clusters,
        "dropped_clusters": dropped,
        "paper_index": index,
    }
    new_state = {"date": ds, "mean": mean, "centers": centers, "labels": names, "shown": sorted(shown_ids),
                 "sizes": [int(len(r["idx"])) for r in rows]}
    return report, new_state


def _entry(p: dict, full: bool) -> dict:
    if full:
        return {"title": tx.clean(p.get("title") or ""), "authors": p.get("authors", []),
                "abs": p.get("abs") or f"https://arxiv.org/abs/{p['id']}", "date": p["_date"], "categories": p.get("categories", [])}
    authors = p.get("authors", [])
    return {"authors": authors if len(authors) < 3 else [authors[0], authors[-1]], "date": p["_date"]}  # page uses first and last only


def add_citation_stats(c: dict, index: Dict[str, dict], by_id: Dict[str, dict]) -> None:
    scored = [(index[i]["citation_count"], index[i].get("influential_count") or 0, i)
              for i in c["all_paper_ids"] if index.get(i, {}).get("citation_count") is not None]
    if not scored:
        return
    top, inf, pid = max(scored)
    if top > 0:
        c["seminal_paper_id"], c["seminal_citations"], c["seminal_influential"] = pid, top, inf
        index[pid] = {**index[pid], **_entry(by_id[pid], True)}
    c["citation_avg"] = round(sum(s[0] for s in scored) / len(scored), 1)
    c["citation_max"] = top
    c["citation_coverage"] = round(len(scored) / max(len(c["all_paper_ids"]), 1), 2)


def refresh_lists(out_dir: str) -> None:
    dated = sorted(os.path.basename(p) for p in glob.glob(os.path.join(out_dir, "*.json")) if not p.endswith("latest.json"))
    with open(os.path.join(out_dir, "trends-list.txt"), "w") as f:
        f.writelines(n + "\n" for n in dated)
    if dated:
        shutil.copyfile(os.path.join(out_dir, dated[-1]), os.path.join(out_dir, "latest.json"))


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
    p.add_argument("--no-citations", action="store_true")
    args = p.parse_args()

    today = datetime.now(timezone.utc).date()
    if args.catch_up:
        # Older reports cannot be rebuilt: their vectors have been pruned.
        since = date.fromisoformat(args.since) if args.since else today - timedelta(days=RETENTION_DAYS - WINDOW_DAYS)
        ends = missed_sundays(args.out_dir, since, today)
    else:
        ends = [date.fromisoformat(args.report_date) if args.report_date else today]
    if not ends:
        print("no missed reports", file=sys.stderr)
        return

    corpus = Corpus(args.papers_dir, args.vectors_dir, ends[0] - timedelta(days=WINDOW_DAYS), ends[-1])
    state_dir = os.path.join(args.out_dir, "state")
    os.makedirs(args.out_dir, exist_ok=True)
    wrote = 0
    for end in ends:
        ds = end.isoformat()
        window = [(end - timedelta(days=i)).isoformat() for i in range(WINDOW_DAYS + 1)]
        total, missing = sum(corpus.total[d] for d in window), sum(corpus.missing[d] for d in window)
        if total < 500:
            print(f"{ds}: only {total} papers in the window, skipped", file=sys.stderr)
            continue
        if missing > 0.05 * total:
            print(f"{ds}: ERROR {missing} of {total} papers have no vector; run pipeline/embed.py first", file=sys.stderr)
            sys.exit(1)
        report, state = build_report(corpus, end, load_state(state_dir, end), not args.no_citations)
        with open(os.path.join(args.out_dir, f"{ds}.json"), "w") as f:
            json.dump(report, f, ensure_ascii=False, separators=(",", ":"))
        save_state(state_dir, ds, mean=state["mean"], centers=state["centers"], labels=np.asarray(state["labels"]),
                   shown=np.asarray(state["shown"]), sizes=np.asarray(state["sizes"]))
        wrote += 1
        print(f"{ds}: {report['paper_count']} papers; top: {', '.join(c['label'] for c in report['clusters'][:3])}", file=sys.stderr, flush=True)
    refresh_lists(args.out_dir)
    if not wrote:
        sys.exit("no report written")


if __name__ == "__main__":
    main()
