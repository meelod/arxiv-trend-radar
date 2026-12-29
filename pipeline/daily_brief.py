"""Generate the daily briefing from embeddings and the abstracts themselves.

No LLM. Papers are ranked by similarity to each line of INTERESTS, themes come
from clustering the day's papers, and all prose is either a count or a sentence
quoted from an abstract. The same input always gives the same briefing.

    python pipeline/daily_brief.py                    every day missing a briefing
    python pipeline/daily_brief.py --data data/papers/2026-09-01.jsonl
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import shutil
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Dict, List

import dotenv
import numpy as np
from sklearn.cluster import KMeans

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from pipeline import text as tx
from pipeline.citations import enrich_paper_index
from pipeline.embed import RETENTION_DAYS, VECTORS_DIR, date_from_path, embed_queries, load_vectors, read_papers

if os.path.exists(".env"):
    dotenv.load_dotenv()

MODEL_NAME = "bge-small-en-v1.5 (no LLM)"
N_PICKS = 8
N_WORTH = 8
N_THEMES = 5
MAX_PER_INTEREST = 3
MIN_PAPERS = 20


def parse_interests(raw: str) -> List[str]:
    lines = [ln.strip().lstrip("-*•").strip() for ln in (raw or "").splitlines()]
    return [ln for ln in lines if len(ln) > 3]


def relevance(z: float) -> int:
    """1-10 from how far a paper stands out from the day's papers on one interest."""
    return int(np.clip(round(3 + 1.75 * z), 1, 10))


def pick_diverse(order: List[int], best: np.ndarray, vecs: np.ndarray, n: int, taken: set) -> List[int]:
    """Walk the ranking, skipping near-duplicates and capping each interest."""
    out: List[int] = []
    per = Counter()
    for i in order:
        if i in taken or per[best[i]] >= MAX_PER_INTEREST:
            continue
        if out and float(np.max(vecs[out] @ vecs[i])) > 0.92:
            continue
        out.append(i)
        per[best[i]] += 1
        if len(out) == n:
            break
    return out


def why(paper: dict, interest: str, rank: int, n: int) -> str:
    """Explain a pick. INTERESTS is a repository secret, so never quote it here."""
    body = set(tx.analyze(tx.doc_text(paper)))
    shared = [w for w in dict.fromkeys(tx.analyze(interest)) if " " not in w and len(w) > 2 and w in body][:4]
    s = f"Ranks #{rank} of {n:,} papers that day against one of your interests."
    if shared:
        s += f" Terms in common: {', '.join(shared)}."
    return s


def build_themes(papers: List[dict], vecs: np.ndarray) -> List[dict]:
    n = len(papers)
    k = int(np.clip(n // 28, 4, 30))
    centered = vecs - vecs.mean(axis=0)
    centered /= np.linalg.norm(centered, axis=1, keepdims=True) + 1e-9
    km = KMeans(n_clusters=k, random_state=42, n_init=5).fit(centered)
    texts = [tx.doc_text(p) for p in papers]
    vec = tx.make_vectorizer(n)
    X = vec.fit_transform(texts)
    cands = tx.distinctive_terms(X, vec.get_feature_names_out(), km.labels_)

    themes = []
    for c in range(k):
        idx = np.flatnonzero(km.labels_ == c)
        if len(idx) < 5:
            continue
        center = centered[idx].mean(axis=0)
        cohesion = float(np.linalg.norm(center))
        near = idx[(centered[idx] @ (center / (cohesion + 1e-9))).argsort()[::-1]]
        phrases = tx.label_phrases(cands.get(c, []), [texts[i] for i in idx], 5)
        if len(phrases) < 2:
            continue
        themes.append({"idx": near, "phrases": phrases, "score": cohesion * np.sqrt(len(idx))})
    themes.sort(key=lambda t: -t["score"])

    out = []
    for t in themes[:N_THEMES]:
        lead = [papers[i] for i in t["idx"][:6]]
        quotes = []
        for p in lead:
            q = tx.contribution(p.get("summary") or "", 260)
            if q:
                quotes.append(f"{tx.shorten(tx.clean(p['title']), 90)} ({p['id']}): “{q}”")
            if len(quotes) == 2:
                break
        summary = f"{len(t['idx'])} papers. Distinctive terms: {', '.join(t['phrases'])}."
        if quotes:
            summary += " Closest to the center of the group: " + " ".join(quotes)
        out.append({
            "name": tx.make_label(t["phrases"]),
            "_inline": tx.join_and(t["phrases"][:2]),  # same name, as written mid-sentence
            "summary": summary,
            "paper_ids": [p["id"] for p in lead],
            "size": int(len(t["idx"])),
        })
    return out


def build_briefing(date: str, papers: List[dict], vectors: Dict[str, np.ndarray], interests: List[str], queries: np.ndarray) -> dict:
    papers = [p for p in papers if p.get("id") in vectors and p.get("title")]
    vecs = np.stack([vectors[p["id"]] for p in papers])
    n = len(papers)

    sims = vecs @ queries.T
    z = (sims - sims.mean(axis=0)) / (sims.std(axis=0) + 1e-9)
    ranks = (-sims).argsort(axis=0).argsort(axis=0) + 1
    best = z.argmax(axis=1)
    top_z = z.max(axis=1)
    order = [int(i) for i in np.argsort(-top_z, kind="stable")]

    picks = pick_diverse(order, best, vecs, min(N_PICKS, n), set())
    worth = pick_diverse(order, best, vecs, min(N_WORTH, n), set(picks))

    top_picks = []
    for i in picks:
        p = papers[i]
        what = tx.contribution(p.get("summary") or "")
        result = tx.finding(p.get("summary") or "", what)
        top_picks.append({
            "arxiv_id": p["id"],
            "title": tx.clean(p["title"]),
            "plain_english": " ".join(x for x in (what, result) if x),
            "why_it_matters": why(p, interests[best[i]], int(ranks[i, best[i]]), n),
            "relevance_score": relevance(float(top_z[i])),
        })
    worth_noting = [
        {"arxiv_id": papers[i]["id"], "one_liner": tx.contribution(papers[i].get("summary") or "", 240) or tx.clean(papers[i]["title"])}
        for i in worth
    ]

    themes = build_themes(papers, vecs)
    cats = Counter((p.get("categories") or ["?"])[0] for p in papers)
    names = [t.pop("_inline") for t in themes][:3]
    headline = (
        f"{n:,} new papers, with concentrated work on {names[0]}"
        if themes else f"{n:,} new papers, no dominant theme"
    )
    overview = f"{n:,} papers were announced across {len(cats)} primary categories, led by " + tx.join_and(
        [f"{c} ({m})" for c, m in cats.most_common(3)]) + "."
    if len(names) > 1:
        overview += f" The other concentrated groups today are {tx.join_and(names[1:])}."
    if top_picks:
        overview += f" The closest match to your interests is “{top_picks[0]['title']}”."
    strong = int((top_z >= 3).sum())
    overview += f" {strong} paper{'s' if strong != 1 else ''} stood out strongly against at least one interest."

    refs = {i for t in themes for i in t["paper_ids"]} | {t["arxiv_id"] for t in top_picks} | {w["arxiv_id"] for w in worth_noting}
    index = {
        p["id"]: {
            "title": tx.clean(p["title"]),
            "authors": p.get("authors", []),
            "abs": p.get("abs") or f"https://arxiv.org/abs/{p['id']}",
            "categories": p.get("categories", []),
        }
        for p in papers if p["id"] in refs
    }
    return {
        "date": date, "paper_count": n, "model": MODEL_NAME, "language": "English",
        "headline": headline, "executive_overview": overview, "themes": themes,
        "top_picks": top_picks, "worth_noting": worth_noting, "paper_index": index,
    }


def refresh_lists(out_dir: str) -> None:
    dated = sorted(os.path.basename(p) for p in glob.glob(os.path.join(out_dir, "*.json")) if not p.endswith("latest.json"))
    with open(os.path.join(out_dir, "briefings-list.txt"), "w") as f:
        f.writelines(n + "\n" for n in dated)
    if dated:
        shutil.copyfile(os.path.join(out_dir, dated[-1]), os.path.join(out_dir, "latest.json"))


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--data", help="brief one papers file, replacing any existing briefing")
    p.add_argument("--since", help="YYYY-MM-DD; default is as far back as vectors are kept")
    p.add_argument("--papers-dir", default="data/papers")
    p.add_argument("--vectors-dir", default=VECTORS_DIR)
    p.add_argument("--out-dir", default="data/briefings")
    p.add_argument("--no-citations", action="store_true")
    args = p.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    if args.data:
        paths = [args.data]
    else:
        since = args.since or (datetime.now(timezone.utc) - timedelta(days=RETENTION_DAYS)).strftime("%Y-%m-%d")
        paths = [f for f in sorted(glob.glob(os.path.join(args.papers_dir, "*.jsonl")))
                 if date_from_path(f) >= since
                 and not os.path.exists(os.path.join(args.out_dir, f"{date_from_path(f)}.json"))]

    interests = parse_interests(os.environ.get("INTERESTS", ""))
    if not interests:
        print("ERROR: INTERESTS is not set", file=sys.stderr)
        sys.exit(1)
    queries = embed_queries(interests)

    failed = []
    for path in paths:
        date = date_from_path(path)
        papers = read_papers(path)
        if len(papers) < MIN_PAPERS:
            print(f"{date}: only {len(papers)} papers, no briefing", file=sys.stderr)
            continue
        vectors = load_vectors(os.path.join(args.vectors_dir, f"{date}.npz"))
        if len(vectors) < 0.9 * len({q['id'] for q in papers}):
            print(f"{date}: ERROR only {len(vectors)} of {len(papers)} papers are embedded", file=sys.stderr)
            failed.append(date)
            continue
        briefing = build_briefing(date, papers, vectors, interests, queries)
        if not args.no_citations:
            try:
                enrich_paper_index(briefing["paper_index"])
            except Exception as e:  # citation counts are a bonus, not a requirement
                print(f"  citations: skipped ({e})", file=sys.stderr)
        with open(os.path.join(args.out_dir, f"{date}.json"), "w") as f:
            json.dump(briefing, f, ensure_ascii=False, indent=2)
        print(f"{date}: {briefing['headline']}", file=sys.stderr, flush=True)

    refresh_lists(args.out_dir)
    if failed:
        sys.exit(f"no briefing for: {', '.join(failed)}")


if __name__ == "__main__":
    main()
