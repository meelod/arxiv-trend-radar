"""arXiv ingestion via OAI-PMH (daily, backfill) and Atom API (specific ids).

Modes:
    --daily                       every day since the newest file, through yesterday
    --from YYYY-MM-DD --until YYYY-MM-DD   fill missing days in [from, until)
    --ids 2604.12345,2604.67890   fetch specific arxiv ids via Atom API

Output: data/papers/{date}.jsonl, one file per arXiv announcement day (UTC),
holding only papers first announced that day. Days that already have a file are
left alone, so re-running a range only fills what is missing.

OAI-PMH endpoint: https://oaipmh.arxiv.org/oai
Atom API endpoint: http://export.arxiv.org/api/query
"""
from __future__ import annotations

import argparse
import bisect
import json
import os
import re
import sys
import time
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from typing import Iterable, Optional
from urllib.parse import urlencode

import dotenv
import requests

if os.path.exists(".env"):
    dotenv.load_dotenv()

OAI_BASE = "https://oaipmh.arxiv.org/oai"
ATOM_BASE = "http://export.arxiv.org/api/query"

# arXiv namespaces
NS = {
    "oai": "http://www.openarchives.org/OAI/2.0/",
    "arxiv": "http://arxiv.org/OAI/arXiv/",
    "atom": "http://www.w3.org/2005/Atom",
}

DELAY_SECONDS = 3.0  # arXiv recommends ~1 req/3s, conservative
FRESH_DAYS = 5          # datestamp this close to the expected day = first announcement
NEIGHBOURS = 60         # papers either side used to place an ID in time
MAX_CATCH_UP_DAYS = 120 # how far back --daily will go to fill missed days
LOOKBACK_DAYS = 60      # days on disk used as reference for placing IDs
USER_AGENT = "arxiv-trend-radar/0.1 (https://github.com/meelod/arxiv-trend-radar)"


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out-dir", default="data/papers", help="output directory")
    p.add_argument("--daily", action="store_true", help="fetch every missing day through yesterday")
    p.add_argument("--from", dest="from_date", help="start date YYYY-MM-DD (inclusive)")
    p.add_argument("--until", dest="until_date", help="end date YYYY-MM-DD (exclusive)")
    p.add_argument("--fill-existing", action="store_true", help="also append missing papers to days already on disk")
    p.add_argument("--ids", help="comma-separated arxiv ids (uses Atom API)")
    p.add_argument("--categories", help="comma-separated categories; defaults to CATEGORIES env var")
    return p.parse_args()


def get_categories() -> list[str]:
    raw = os.environ.get("CATEGORIES", "")
    if not raw.strip():
        print("ERROR: CATEGORIES env var not set", file=sys.stderr)
        sys.exit(1)
    return [c.strip() for c in raw.split(",") if c.strip()]


def load_done_ids(out_path: str) -> set[str]:
    if not os.path.exists(out_path):
        return set()
    done: set[str] = set()
    with open(out_path) as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue
            pid = rec.get("id")
            if pid:
                done.add(pid)
    return done


def http_get(url: str, params: Optional[dict] = None, timeout: int = 120) -> str:
    """GET with retry on 503/429."""
    headers = {"User-Agent": USER_AGENT}
    for attempt in range(5):
        resp = requests.get(url, params=params, headers=headers, timeout=timeout)
        if resp.status_code == 200:
            # arXiv sends UTF-8 without saying so, and requests would guess Latin-1.
            return resp.content.decode("utf-8")
        if resp.status_code in (429, 503):
            wait = min(60, DELAY_SECONDS * (2 ** attempt))
            print(f"  HTTP {resp.status_code}, retry {attempt + 1}/5 after {wait:.0f}s", file=sys.stderr)
            time.sleep(wait)
            continue
        resp.raise_for_status()
    raise RuntimeError(f"failed after 5 retries: {url}")


# ---------------------------------------------------------------------------
# OAI-PMH path (daily and backfill)
# ---------------------------------------------------------------------------

def oai_set_for_category(category: str) -> str:
    """Convert arXiv category code to OAI-PMH set spec.
    cs.AI -> cs:cs:AI ; eess.SP -> eess:eess:SP ; q-fin.TR -> q-fin:q-fin:TR
    Top-level archives without subcategory (e.g. quant-ph) -> just the archive name.
    """
    if "." in category:
        archive, sub = category.split(".", 1)
        return f"{archive}:{archive}:{sub}"
    return category


def parse_oai_record(record: ET.Element) -> Optional[dict]:
    """Parse one <oai:record> element into our paper dict shape."""
    metadata = record.find("oai:metadata", NS)
    if metadata is None:
        return None
    arxiv_el = metadata.find("arxiv:arXiv", NS)
    if arxiv_el is None:
        return None

    def text(tag: str) -> str:
        el = arxiv_el.find(f"arxiv:{tag}", NS)
        return el.text.strip() if el is not None and el.text else ""

    arxiv_id = text("id")
    if not arxiv_id:
        return None

    authors = []
    authors_el = arxiv_el.find("arxiv:authors", NS)
    if authors_el is not None:
        for a in authors_el.findall("arxiv:author", NS):
            keyname = a.find("arxiv:keyname", NS)
            forenames = a.find("arxiv:forenames", NS)
            parts = []
            if forenames is not None and forenames.text:
                parts.append(forenames.text.strip())
            if keyname is not None and keyname.text:
                parts.append(keyname.text.strip())
            if parts:
                authors.append(" ".join(parts))

    categories_text = text("categories")
    categories = categories_text.split() if categories_text else []

    return {
        "id": arxiv_id,
        "title": " ".join(text("title").split()),
        "authors": authors,
        "summary": text("abstract"),
        "categories": categories,
        "abs": f"https://arxiv.org/abs/{arxiv_id}",
        "pdf": f"https://arxiv.org/pdf/{arxiv_id}",
        "comment": text("comments"),
        "doi": text("doi"),
        "journal_ref": text("journal-ref"),
        "published": text("created"),
        "updated": text("updated"),
    }


def fetch_oai_window(
    category: str,
    from_date: str,
    until_date: str,
) -> Iterable[tuple[dict, date]]:
    """Yield (paper, datestamp) for one category over [from_date, until_date], both inclusive."""
    set_spec = oai_set_for_category(category)
    params = {
        "verb": "ListRecords",
        "from": from_date,
        "until": until_date,
        "set": set_spec,
        "metadataPrefix": "arXiv",
    }
    page = 0
    while True:
        page += 1
        print(f"  [OAI] {category} page {page} (from={from_date} until={until_date})", file=sys.stderr)
        xml_text = http_get(OAI_BASE, params=params)
        try:
            root = ET.fromstring(xml_text)
        except ET.ParseError as e:
            raise RuntimeError(f"unreadable OAI response for {category} page {page}: {e}") from e

        # Check for OAI errors
        err = root.find("oai:error", NS)
        if err is not None:
            code = err.get("code", "?")
            if code == "noRecordsMatch":
                return  # empty window for this category, normal
            raise RuntimeError(f"OAI error [{code}] for {category}: {err.text}")

        list_records = root.find("oai:ListRecords", NS)
        if list_records is None:
            return

        for record in list_records.findall("oai:record", NS):
            paper = parse_oai_record(record)
            stamp = record.findtext("oai:header/oai:datestamp", "", NS)[:10]
            if paper and stamp:
                yield paper, date.fromisoformat(stamp)

        token_el = list_records.find("oai:resumptionToken", NS)
        if token_el is None or not (token_el.text or "").strip():
            return  # last page

        # Use resumption token for next page; OAI-PMH replaces all params with just verb+token
        params = {"verb": "ListRecords", "resumptionToken": token_el.text.strip()}
        time.sleep(DELAY_SECONDS)


# ---------------------------------------------------------------------------
# Atom API path (specific ids)
# ---------------------------------------------------------------------------

def parse_atom_entry(entry: ET.Element) -> Optional[dict]:
    def text(tag: str) -> str:
        el = entry.find(f"atom:{tag}", NS)
        return el.text.strip() if el is not None and el.text else ""

    raw_id = text("id")  # http://arxiv.org/abs/2604.12345v1
    m = re.search(r"abs/([^v]+)", raw_id)
    arxiv_id = m.group(1) if m else raw_id.split("/")[-1].split("v")[0]
    if not arxiv_id:
        return None

    authors: list[str] = []
    for a in entry.findall("atom:author", NS):
        name_el = a.find("atom:name", NS)
        if name_el is not None and name_el.text:
            authors.append(name_el.text.strip())

    categories: list[str] = []
    for cat in entry.findall("atom:category", NS):
        term = cat.get("term")
        if term:
            categories.append(term)

    return {
        "id": arxiv_id,
        "title": " ".join(text("title").split()),
        "authors": authors,
        "summary": " ".join(text("summary").split()),
        "categories": categories,
        "abs": f"https://arxiv.org/abs/{arxiv_id}",
        "pdf": f"https://arxiv.org/pdf/{arxiv_id}",
        "comment": "",
        "published": text("published"),
        "updated": text("updated"),
    }


def fetch_atom_ids(ids: list[str]) -> Iterable[dict]:
    # Atom API supports up to 200 ids per call via id_list
    for i in range(0, len(ids), 100):
        batch = ids[i:i + 100]
        params = {"id_list": ",".join(batch), "max_results": str(len(batch))}
        print(f"  [Atom] fetching {len(batch)} ids", file=sys.stderr)
        xml_text = http_get(ATOM_BASE, params=params)
        try:
            root = ET.fromstring(xml_text)
        except ET.ParseError as e:
            print(f"  XML parse error: {e}", file=sys.stderr)
            continue
        for entry in root.findall("atom:entry", NS):
            paper = parse_atom_entry(entry)
            if paper:
                yield paper
        time.sleep(DELAY_SECONDS)


# ---------------------------------------------------------------------------
# Harvest: one pass over the window, split into one file per announcement day
# ---------------------------------------------------------------------------

def existing_days(out_dir: str) -> list[date]:
    """Days that already have a non-empty papers file, oldest first."""
    days = []
    for name in os.listdir(out_dir):
        m = re.fullmatch(r"(\d{4}-\d{2}-\d{2})\.jsonl", name)
        if m and os.path.getsize(os.path.join(out_dir, name)) > 0:
            days.append(date.fromisoformat(m.group(1)))
    return sorted(days)


def catch_up_start(out_dir: str, end: date) -> date:
    days = [d for d in existing_days(out_dir) if d < end]
    if not days:
        return end - timedelta(days=1)
    return max(days[-1] + timedelta(days=1), end - timedelta(days=MAX_CATCH_UP_DAYS))


def id_key(arxiv_id: str) -> Optional[int]:
    """2608.01234 -> 260801234. IDs are issued in submission order."""
    m = re.fullmatch(r"(\d{4})\.(\d{4,5})", arxiv_id)
    return int(m.group(1)) * 100000 + int(m.group(2)) if m else None


def id_month(key: int) -> tuple[date, date]:
    """(first day of the ID's month, last day a paper from it is plausibly new)."""
    yy, mm = divmod(key // 100000, 100)
    mm = min(max(mm, 1), 12)
    return date(2000 + yy, mm, 1), date(2000 + yy + mm // 12, mm % 12 + 1, 1) + timedelta(days=10)


class AnnouncementCalendar:
    """Works out when a paper first appeared from where its ID falls.

    Neither date in an OAI-PMH record can be used for this: the datestamp is
    the last change of any kind, and `created` is the date of the latest
    version, not the first. IDs never change and are handed out in order, so a
    paper was announced when its neighbours by ID were. Revisions only move a
    neighbour's date later, hence the low percentile.
    """

    def __init__(self, dated_ids: Iterable[tuple[str, date]]):
        rows = []
        for i, d in dated_ids:
            k = id_key(i)
            if k is None:
                continue
            first, last = id_month(k)
            if first <= d <= last:  # anything later is a revision and says nothing
                rows.append((k, d.toordinal()))
        rows.sort()
        self.keys = [k for k, _ in rows]
        self.days = [d for _, d in rows]

    def expected(self, arxiv_id: str) -> Optional[date]:
        k = id_key(arxiv_id)
        if k is None:
            return None
        i = bisect.bisect_left(self.keys, k)
        near = [self.days[j] for j in range(max(0, i - NEIGHBOURS), min(len(self.keys), i + NEIGHBOURS))
                if self.keys[j] // 100000 == k // 100000 and abs(self.keys[j] - k) < 3000]
        if len(near) < 8:
            return None
        near.sort()
        return date.fromordinal(near[len(near) // 5])

    def day(self, arxiv_id: str, datestamp: date) -> Optional[date]:
        """Announcement day, or None when this is a revision of an older paper."""
        k = id_key(arxiv_id)
        if k is None:
            return None  # pre-2007 ID
        expected = self.expected(arxiv_id)
        if expected is None:  # no neighbours to go by, so trust the month in the ID
            return datestamp if datestamp <= id_month(k)[1] else None
        # Moderation can hold a paper for days, so a slightly late datestamp is real.
        return datestamp if 0 <= (datestamp - expected).days <= FRESH_DAYS else expected


def assign_days(records: Iterable[tuple[dict, date]], on_disk: dict[str, date], start: date, end: date,
                skip_days: set[date]) -> dict[date, dict[str, dict]]:
    """Group new papers by announcement day, dropping revisions and known papers."""
    records = list(records)
    calendar = AnnouncementCalendar(
        list(on_disk.items()) + [(p["id"], stamp) for p, stamp in records if p["id"] not in on_disk])
    by_day: dict[date, dict[str, dict]] = {}
    for paper, stamp in records:
        if paper["id"] in on_disk:
            continue
        day = calendar.day(paper["id"], stamp)
        if day is not None and start <= day < end and day not in skip_days:
            by_day.setdefault(day, {})[paper["id"]] = paper
    return by_day


def harvest(categories: list[str], start: date, end: date, out_dir: str, fill_existing: bool = False) -> None:
    """Write data/papers/{day}.jsonl for each day in [start, end) not on disk yet.

    With fill_existing, papers missing from days already on disk are appended
    too. Use it after adding a category.

    Records are requested through today, not just through `end`: a paper that was
    announced in the window but revised since carries a later datestamp.
    """
    have = existing_days(out_dir)
    skip_days = set() if fill_existing else set(have)
    on_disk: dict[str, date] = {}
    for d in have:
        if d >= start - timedelta(days=LOOKBACK_DAYS):
            for pid in load_done_ids(os.path.join(out_dir, f"{d.isoformat()}.jsonl")):
                on_disk.setdefault(pid, d)

    today = datetime.now(timezone.utc).date()
    records: dict[str, tuple[dict, date]] = {}
    for cat in categories:
        # OAI-PMH `until` is INCLUSIVE.
        for paper, stamp in fetch_oai_window(cat, start.isoformat(), today.isoformat()):
            records.setdefault(paper["id"], (paper, stamp))
        time.sleep(DELAY_SECONDS)

    by_day = assign_days(records.values(), on_disk, start, end, skip_days)
    for day in sorted(by_day):
        out_path = os.path.join(out_dir, f"{day.isoformat()}.jsonl")
        tmp = out_path + ".tmp"
        with open(tmp, "w") as f:
            if os.path.exists(out_path):
                with open(out_path) as old:
                    f.write(old.read())
            for paper in by_day[day].values():
                f.write(json.dumps(paper) + "\n")
        os.replace(tmp, out_path)
        print(f"{day.isoformat()}: {len(by_day[day])} papers", file=sys.stderr)
    total = sum(len(v) for v in by_day.values())
    print(f"Done. Wrote {total} papers across {len(by_day)} day(s).", file=sys.stderr)


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------

def main() -> None:
    args = parse_args()

    os.makedirs(args.out_dir, exist_ok=True)

    if args.ids:
        # Specific id fetch — write to a single dated file based on today
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        out_path = os.path.join(args.out_dir, f"{today}.jsonl")
        ids = [i.strip() for i in args.ids.split(",") if i.strip()]
        done = load_done_ids(out_path)
        new = 0
        with open(out_path, "a") as f:
            for paper in fetch_atom_ids(ids):
                if paper["id"] in done:
                    continue
                done.add(paper["id"])
                f.write(json.dumps(paper) + "\n")
                f.flush()
                new += 1
        print(f"Wrote {new} new records to {out_path}", file=sys.stderr)
        return

    cats_arg = args.categories or os.environ.get("CATEGORIES", "")
    if not cats_arg.strip():
        print("ERROR: CATEGORIES env var or --categories arg required", file=sys.stderr)
        sys.exit(1)
    categories = [c.strip() for c in cats_arg.split(",") if c.strip()]

    # Determine date window [start, end)
    if args.daily:
        # Everything since the newest day on disk, through yesterday UTC. A run
        # that was skipped or failed is therefore picked up by the next one.
        end = datetime.now(timezone.utc).date()
        start = catch_up_start(args.out_dir, end)
    elif args.from_date and args.until_date:
        start = datetime.strptime(args.from_date, "%Y-%m-%d").date()
        end = datetime.strptime(args.until_date, "%Y-%m-%d").date()
    else:
        print("ERROR: specify --daily, --from/--until, or --ids", file=sys.stderr)
        sys.exit(2)

    if start >= end:
        print(f"nothing to fetch: {start} is not before {end}", file=sys.stderr)
        return

    harvest(categories, start, end, args.out_dir, args.fill_existing)


if __name__ == "__main__":
    main()
