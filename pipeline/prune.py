"""Delete vectors older than the retention window.

Goes by the date in the file name. File modification times are useless here:
a fresh git checkout stamps every file with today's date.
"""
from __future__ import annotations

import glob
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from pipeline.embed import RETENTION_DAYS, VECTORS_DIR, date_from_path


def main() -> None:
    cutoff = (datetime.now(timezone.utc) - timedelta(days=RETENTION_DAYS)).strftime("%Y-%m-%d")
    old = [p for p in glob.glob(os.path.join(VECTORS_DIR, "*.npz")) if date_from_path(p) < cutoff]
    for p in old:
        os.remove(p)
    print(f"pruned {len(old)} vector files older than {cutoff}", file=sys.stderr)


if __name__ == "__main__":
    main()
