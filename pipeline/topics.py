"""Sort papers into the reading topics defined in pipeline/topics.json.

A paper joins a topic when its embedding is close to the topic's descriptions
and its text uses the topic's vocabulary, or when either signal is very strong.
Both signals are fixed rules, so a paper's topics never change between runs.

    python pipeline/topics.py      update data/topics/ from papers on disk

Writes data/topics/{slug}.json and data/topics/index.json. Entries older than
the vectors kept on disk are carried over from the previous file.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Dict, List

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from pipeline import text as tx
from pipeline.citations import fetch_citations
from pipeline.institutions import fetch_people, fetch_places
from pipeline.embed import VECTORS_DIR, date_from_path, embed_queries, load_vectors, read_papers

CONFIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "topics.json")
# What an unrelated abstract looks like. Similarity is measured against this.
BACKGROUND = ["computer science research paper", "a new machine learning method", "experimental results on benchmark datasets",
              "software system implementation", "image recognition with neural networks", "signal processing algorithm"]
WITH_VOCAB = 0.065   # margin over background needed when the vocabulary matches
WITHOUT_VOCAB = 0.14  # ... and when it does not
WITH_TITLE = 0.03    # ... and when the vocabulary is in the title
HOME_BONUS = 0.03    # for papers in one of the topic's home categories
AWAY_PENALTY = 0.015 # for the rest, when a topic has home categories
DAILY_LOOKUPS = 1000  # papers; 50 per request
MAX_PAPERS = 600     # per topic, newest first, unless keep_all


class Topic:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.slug = cfg["slug"]
        self.strong = re.compile(cfg["strong"], re.I)
        # Words that only signal the topic in its home categories: "governance"
        # in a security paper usually means access control.
        self.strong_home = re.compile(cfg["strong_home"], re.I) if cfg.get("strong_home") else None
        self.home = set(cfg.get("home_categories", []))
        self.require = re.compile(cfg["require"], re.I) if cfg.get("require") else None
        self.subs = [(s["name"], re.compile(s["pattern"], re.I)) for s in cfg.get("subtopics", [])]
        self.q = embed_queries(cfg["queries"])

    def matches(self, papers: List[dict], vecs: np.ndarray, base: np.ndarray) -> List[tuple[int, float]]:
        margin = (vecs @ self.q.T).max(axis=1) - base
        at_home = [bool(self.home & set(p.get("categories") or [])) for p in papers]
        if self.home:
            margin += np.where(at_home, HOME_BONUS, -AWAY_PENALTY)
        out = []
        for i in np.flatnonzero(margin > WITH_TITLE):
            p = papers[i]
            title, body = p.get("title") or "", p.get("summary") or ""
            if self.require and not self.require.search(f"{title} {body}"):
                continue
            vocab = [self.strong] + ([self.strong_home] if self.strong_home and at_home[i] else [])
            hits = len({m.lower() for v in vocab for m in v.findall(body)})
            need = WITH_TITLE if any(v.search(title) for v in vocab) else WITH_VOCAB if hits else WITHOUT_VOCAB
            if hits >= 3:
                need = min(need, WITH_TITLE)
            if margin[i] >= need:
                out.append((int(i), float(margin[i])))
        return out

    def subtopics(self, p: dict) -> List[str]:
        """Sub-areas by weighted keyword hits; the title counts three times."""
        title, body = p.get("title") or "", p.get("summary") or ""
        scores = [(3 * len(r.findall(title)) + len(r.findall(body)), name) for name, r in self.subs]
        best = max((s for s, _ in scores), default=0)
        if best == 0:
            return []
        keep = sorted((x for x in scores if x[0] >= max(2, 0.5 * best) or x[0] == best), key=lambda x: -x[0])
        return [name for _, name in keep[:3]]


def entry(p: dict, date: str, margin: float, topic: Topic) -> dict:
    what = tx.contribution(p.get("summary") or "", 320)
    e = {"id": p["id"], "date": date, "title": tx.clean(p["title"]), "authors": p.get("authors", [])[:12],
         "n_authors": len(p.get("authors", [])), "categories": p.get("categories", [])[:5], "summary": what, "score": round(margin, 3)}
    if len(p.get("authors", [])) > 12:
        e["last"] = p["authors"][-1]  # usually the group's lead
    if topic.subs:
        e["subtopics"] = topic.subtopics(p)
    return e


def add_institutions(out_dir: str, entries: List[dict], everything: bool) -> None:
    """Fill in entry["at"] = {institution ID: [authors there]}, and keep places.json, the names behind the IDs."""
    path = os.path.join(out_dir, "places.json")
    places: Dict[str, dict] = {}
    if os.path.exists(path):
        with open(path) as f:
            places = json.load(f)
    # OpenAlex can take weeks to add a paper, so recent ones are tried again each day.
    since = (datetime.now(timezone.utc) - timedelta(days=60)).strftime("%Y-%m-%d")
    todo = dict.fromkeys(e["id"] for e in sorted(entries, key=lambda e: e["date"], reverse=True)
                         if "at" not in e and (everything or e["date"] >= since))
    found = fetch_people(list(todo) if everything else list(todo)[:DAILY_LOOKUPS])
    for e in entries:
        e.pop("affiliations", None)  # an earlier, thinner source
        if e["id"] in found:
            e["at"] = found[e["id"]]
    used = {i for e in entries for i in e.get("at", {})}
    places.update(fetch_places(sorted(used - places.keys())))
    with open(path, "w") as f:
        json.dump({k: v for k, v in sorted(places.items()) if k in used}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"institutions: {len(found)} new, known for {sum('at' in e for e in entries)} of {len(entries)} entries", file=sys.stderr)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--papers-dir", default="data/papers")
    ap.add_argument("--vectors-dir", default=VECTORS_DIR)
    ap.add_argument("--out-dir", default="data/topics")
    ap.add_argument("--no-citations", action="store_true", help="skip citation and institution lookups")
    ap.add_argument("--all-institutions", action="store_true", help="look up every paper with no known institution, not just recent ones")
    args = ap.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    with open(CONFIG) as f:
        topics = [Topic(c) for c in json.load(f)]
    bg = embed_queries(BACKGROUND)
    found: Dict[str, Dict[str, dict]] = {t.slug: {} for t in topics}
    days = 0
    first_day = None
    for path in sorted(glob.glob(os.path.join(args.papers_dir, "*.jsonl"))):
        date = date_from_path(path)
        vectors = load_vectors(os.path.join(args.vectors_dir, f"{date}.npz"))
        papers = [p for p in read_papers(path) if p.get("id") in vectors and p.get("title")]
        if not papers:
            continue
        days += 1
        first_day = first_day or date
        vecs = np.stack([vectors[p["id"]] for p in papers])
        base = (vecs @ bg.T).max(axis=1)
        for t in topics:
            for i, margin in t.matches(papers, vecs, base):
                found[t.slug].setdefault(papers[i]["id"], entry(papers[i], date, margin, t))
    if not days:
        sys.exit("no embedded papers on disk; run pipeline/embed.py first")

    index = []
    chosen = []
    for t in topics:
        path = os.path.join(args.out_dir, f"{t.slug}.json")
        rows = found[t.slug]
        if os.path.exists(path):
            with open(path) as f:
                for old in json.load(f)["papers"]:
                    if old["date"] < first_day:
                        rows.setdefault(old["id"], old)
                    elif old["id"] in rows:  # keep known citations if the lookup fails today
                        rows[old["id"]].update({k: old[k] for k in ("citations", "at") if k in old})
        papers = sorted(rows.values(), key=lambda e: (e["date"], e["score"], e["id"]), reverse=True)
        if not t.cfg.get("keep_all"):
            papers = papers[:MAX_PAPERS]
        if t.cfg.get("keep_all") and not args.no_citations:
            try:
                for pid, rec in fetch_citations([e["id"] for e in papers]).items():
                    if rec.get("found") and pid in rows:
                        rows[pid]["citations"] = rec["citation_count"]
            except Exception as ex:  # citation counts are a bonus, not a requirement
                print(f"  citations: skipped ({ex})", file=sys.stderr)
        chosen.append((t, papers))

    if not args.no_citations:
        add_institutions(args.out_dir, [e for _, papers in chosen for e in papers], args.all_institutions)

    for t, papers in chosen:
        path = os.path.join(args.out_dir, f"{t.slug}.json")
        subs = Counter(s for e in papers for s in e.get("subtopics", []))
        meta = {"slug": t.slug, "name": t.cfg["name"], "blurb": t.cfg["blurb"], "count": len(papers),
                "from": papers[-1]["date"] if papers else None, "to": papers[0]["date"] if papers else None,
                "subtopics": [{"name": n, "count": subs[n]} for n, _ in t.subs if subs[n]]}
        with open(path, "w") as f:
            json.dump({**meta, "papers": papers}, f, ensure_ascii=False, separators=(",", ":"))
        index.append(meta)
        print(f"{t.slug}: {len(papers)} papers", file=sys.stderr)
    with open(os.path.join(args.out_dir, "index.json"), "w") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
