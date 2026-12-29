"""Which university or company each author of a paper belongs to, from OpenAlex.

OpenAlex reads affiliations off the papers themselves and is free without a key
up to a daily limit, so lookups are batched and anything already known is kept.
Its matching is automatic: expect gaps, and now and then a wrong match.
"""
from __future__ import annotations

import re
import sys
import time
from typing import Dict, Iterable, List

import requests

API = "https://api.openalex.org"
USER_AGENT = "python-requests"
BATCH = 50
MAX_AUTHORS = 40
_ARXIV = re.compile(r"arxiv(?:\.org/(?:abs|pdf)/|\.)(\d{4}\.\d{4,5})", re.I)


def _get(path: str, params: dict) -> dict:
    for attempt in range(4):
        r = requests.get(f"{API}/{path}", params=params, headers={"User-Agent": USER_AGENT}, timeout=60)
        if r.status_code == 200:
            return r.json()
        if r.status_code not in (429, 500, 502, 503) or attempt == 3 or r.headers.get("x-ratelimit-remaining") == "0":
            raise RuntimeError(f"OpenAlex answered {r.status_code}")
        time.sleep(3 * 2 ** attempt)
    raise AssertionError


def _arxiv_ids(work: dict) -> set:
    """A paper that is also in a journal or on SSRN can be listed under that DOI, with arXiv as one of its locations."""
    urls = [work.get("doi") or ""] + [str(loc.get(k) or "") for loc in work.get("locations") or [] for k in ("landing_page_url", "pdf_url")]
    return {m.group(1) for u in urls for m in _ARXIV.finditer(u)}


def _name(raw: str) -> str:
    """'Zhu, Genliang' -> 'Genliang Zhu'"""
    last, sep, first = raw.partition(", ")
    suffix = first.strip(". ").lower() in {"jr", "sr", "ii", "iii", "iv", "phd", "md"}
    return " ".join((f"{first} {last}" if sep and "," not in first and not suffix else raw).split())


def _batches(items: Iterable[str], n: int) -> Iterable[List[str]]:
    items = list(items)
    for i in range(0, len(items), n):
        yield items[i:i + n]


def fetch_people(arxiv_ids: Iterable[str]) -> Dict[str, Dict[str, List[str]]]:
    """{arXiv ID: {institution ID: [author, ...]}} for papers where OpenAlex knows at least one."""
    out: Dict[str, Dict[str, List[str]]] = {}
    for batch in _batches(arxiv_ids, BATCH):
        try:
            data = _get("works", {"filter": "doi:" + "|".join(f"10.48550/arxiv.{i}" for i in batch),
                                  "select": "doi,authorships,locations", "per-page": 100})
        except (RuntimeError, requests.RequestException) as ex:
            print(f"  institutions: stopped early ({ex})", file=sys.stderr)
            break
        for work in data["results"]:
            people: Dict[str, List[str]] = {}
            for a in (work.get("authorships") or [])[:MAX_AUTHORS]:
                name = a.get("raw_author_name") or (a.get("author") or {}).get("display_name")
                for inst in a.get("institutions") or []:
                    if name and inst.get("id"):
                        names = people.setdefault(inst["id"].rsplit("/", 1)[-1], [])
                        if _name(name) not in names:
                            names.append(_name(name))
            for pid in _arxiv_ids(work) & set(batch):
                if len(people) > len(out.get(pid, {})):
                    out[pid] = people
        time.sleep(0.2)
    return out


def fetch_places(ids: Iterable[str]) -> Dict[str, dict]:
    """{institution ID: {name, short}}, where short holds abbreviations such as MIT."""
    out: Dict[str, dict] = {}
    for batch in _batches(ids, BATCH):
        try:
            data = _get("institutions", {"filter": "id:" + "|".join(batch), "select": "id,display_name,display_name_acronyms", "per-page": 100})
        except (RuntimeError, requests.RequestException) as ex:
            print(f"  institutions: names stopped early ({ex})", file=sys.stderr)
            break
        for i in data["results"]:
            out[i["id"].rsplit("/", 1)[-1]] = {"name": i["display_name"], "short": (i.get("display_name_acronyms") or [])[:3]}
        time.sleep(0.2)
    return out
