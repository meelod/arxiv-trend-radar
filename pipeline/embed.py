"""Embed papers with a small open-source model that runs on CPU. No API key.

Reads data/papers/{date}.jsonl, embeds title + abstract per paper, and writes
data/vectors/{date}.npz:
    ids   array of arXiv ids
    vecs  int8 array, one unit-length row per paper scaled by 127

Resume-friendly: a day is only (re)embedded when papers are missing from it.

    python pipeline/embed.py                       every day still missing vectors
    python pipeline/embed.py --since 2026-09-01    only days from this date on
    python pipeline/embed.py --data data/papers/2026-09-01.jsonl
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Dict, List

import numpy as np

EMBED_MODEL = "BAAI/bge-small-en-v1.5"  # 384 dims, MIT licence, 64 MB
VECTORS_DIR = "data/vectors"
RETENTION_DAYS = 220  # trends count back 183 days; the rest is slack for late reports
CHUNK = 64

_model = None


def model(threads: int | None = None):
    global _model
    if _model is None:
        from fastembed import TextEmbedding
        _model = TextEmbedding(EMBED_MODEL, threads=threads)
    return _model


def embed_queries(texts: List[str]) -> np.ndarray:
    v = np.asarray(list(model().query_embed(texts)), dtype=np.float32)
    return v / np.linalg.norm(v, axis=1, keepdims=True)


def _embed_chunk(texts: List[str]) -> np.ndarray:
    v = np.asarray(list(model(threads=1).embed(texts, batch_size=32)), dtype=np.float32)
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    return np.round(v * 127).astype(np.int8)


def text_for_embedding(item: dict) -> str:
    title = (item.get("title") or "").strip()
    abstract = " ".join((item.get("summary") or "").split())
    return f"{title}\n\n{abstract}"[:2500]


def date_from_path(path: str) -> str:
    m = re.search(r"(\d{4}-\d{2}-\d{2})", os.path.basename(path))
    if not m:
        raise ValueError(f"could not extract date from {path}")
    return m.group(1)


def read_papers(path: str) -> List[dict]:
    with open(path) as f:
        return [json.loads(line) for line in f if line.strip()]


def load_vectors(path: str) -> Dict[str, np.ndarray]:
    """{arxiv id: unit float32 vector} for one day; {} if not embedded yet."""
    if not os.path.exists(path):
        return {}
    with np.load(path) as z:
        ids, vecs = z["ids"], z["vecs"].astype(np.float32)
    vecs /= np.linalg.norm(vecs, axis=1, keepdims=True)
    return dict(zip(ids.tolist(), vecs))


def save_vectors(path: str, ids: List[str], vecs: np.ndarray) -> None:
    tmp = path + ".tmp.npz"
    np.savez_compressed(tmp, ids=np.asarray(ids), vecs=vecs)
    os.replace(tmp, path)


def embed_day(path: str, out_dir: str, pool: ProcessPoolExecutor, known: Dict[str, np.ndarray]) -> int:
    """Embed one day. `known` carries the previous day's vectors: days fetched
    before August 2026 repeat papers from the day after."""
    papers = {p["id"]: p for p in read_papers(path) if p.get("id")}
    out_path = os.path.join(out_dir, f"{date_from_path(path)}.npz")
    have: Dict[str, np.ndarray] = {}
    if os.path.exists(out_path):
        with np.load(out_path) as z:
            have = dict(zip(z["ids"].tolist(), z["vecs"]))
    before = len(have)
    have.update({i: known[i] for i in papers if i in known and i not in have})
    # Similar lengths together = less padding, much faster.
    todo = sorted((i for i in papers if i not in have), key=lambda i: len(text_for_embedding(papers[i])))
    if todo or len(have) > before:
        _embed_missing(papers, todo, have, pool)
        ids = [i for i in papers if i in have]
        save_vectors(out_path, ids, np.stack([have[i] for i in ids]))
    known.clear()
    known.update(have)
    return len(todo)


def _embed_missing(papers: Dict[str, dict], todo: List[str], have: Dict[str, np.ndarray], pool: ProcessPoolExecutor) -> None:
    chunks = [todo[i:i + CHUNK] for i in range(0, len(todo), CHUNK)]
    for ids, vecs in zip(chunks, pool.map(_embed_chunk, [[text_for_embedding(papers[i]) for i in c] for c in chunks])):
        have.update(zip(ids, vecs))


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--data", help="embed one papers file")
    p.add_argument("--since", help="YYYY-MM-DD; default is the retention window")
    p.add_argument("--papers-dir", default="data/papers")
    p.add_argument("--out-dir", default=VECTORS_DIR)
    p.add_argument("--workers", type=int, default=os.cpu_count() or 1)
    args = p.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    if args.data:
        paths = [args.data]
    else:
        since = args.since or (datetime.now(timezone.utc) - timedelta(days=RETENTION_DAYS)).strftime("%Y-%m-%d")
        paths = [f for f in sorted(glob.glob(os.path.join(args.papers_dir, "*.jsonl"))) if date_from_path(f) >= since]

    model()  # download once, before the workers start
    total = 0
    known: Dict[str, np.ndarray] = {}
    with ProcessPoolExecutor(args.workers) as pool:
        for path in paths:
            n = embed_day(path, args.out_dir, pool, known)
            total += n
            if n:
                print(f"{date_from_path(path)}: embedded {n}", file=sys.stderr, flush=True)
    print(f"Done. Embedded {total} papers.", file=sys.stderr)


if __name__ == "__main__":
    main()
