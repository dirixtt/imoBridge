"""Private, limited SHAROIT PLYUS experiment. No website code is executed."""
from hashlib import sha256
from pathlib import Path
import json
import os
import re
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]
PILOT = os.environ.get("IMOBRIDGE_PILOT")
EXPANDED = PILOT in ("v2", "v3", "v4")
WORK = ROOT / "private" / (f"uzsl-{PILOT}" if EXPANDED else "pilot")
# Inventory read by the landmark and export tools.
INVENTORY = ROOT / "private" / (f"uzsl-{PILOT}" if PILOT in ("v3", "v4") else "uzsl-v2") / "sources.json"
# Keep titles as given. Distinct dictionary IDs are not necessarily distinct examples.
POSITIVE = (229, 851, 335, 877, 233, 1805, 1727, 1731, 1742, 1755, 1778, 1803, 1811, 1818)
OTHER = (586, 1067, 140)
if EXPANDED:
    POSITIVE += (1720, 1725, 1751, 1786, 1799, 1815, 1819, 1842)
    OTHER += (1723, 1738, 1754, 1764, 1766, 1791, 1840, 1843)
if PILOT in ("v3", "v4"):
    # First batch of everyday words. Each reference stays below 0.5 cosine with every
    # other word and rarely wins on unrelated Slovo signs. docs/uzsl-fewshot.md has the
    # comparison and the words held back.
    POSITIVE += (252, 842, 513, 1744, 1660, 1023, 1067, 1011, 1075, 1338, 1294, 236, 1748,
                 1774, 1758, 1775)
    OTHER = ()
if PILOT == "v4":
    # Second batch. Each reference stays below 0.4 cosine with every other word.
    POSITIVE += (
        316, 219, 309, 829, 306, 344, 181, 360, 285, 1200, 1064, 1088, 1104, 551, 425,
        480, 434, 490, 371, 1724, 339, 544, 507, 452, 1395, 1387, 1333, 1362, 172, 1757,
        193, 1793, 1721, 1788, 1776, 1735, 145, 147, 1220, 1611, 1684, 824, 1337, 586,
        637, 691, 817, 1621, 1637, 859, 846, 1246, 845, 1241, 1336, 1578, 751, 175, 352,
        177, 188,
    )
BASE = "https://imo-ishora.uz/dictionary/"
ALLOWED = r"https://dkn3dg181el03\.cloudfront\.net/uzsl/public/dictionary/[a-zA-Z0-9_/-]+\.mp4"


def fetch(url, cap):
    return subprocess.check_output([
        "curl", "-q", "-fsS", "--proto", "=https", "--max-time", "45", "--retry", "2",
        "--max-filesize", str(cap), url,
    ], timeout=50)


def records():
    catalog = json.loads((ROOT / "apps/web/public/sharoit.json").read_text(encoding="utf8"))
    terms = {int(item["slug"].split("-")[0]): (item["uz"], g["slug"] + "/" + item["slug"])
             for g in catalog["groups"] for item in g["items"]}
    sources = []
    for key in POSITIVE + OTHER:
        title, path = terms[key]
        if not re.fullmatch(r"\d+-[a-z0-9-]+/\d+-[a-z0-9-]+", path):
            raise ValueError("Unexpected dictionary path")
        page = fetch(BASE + path, 1_500_000).decode("utf8")
        scripts = re.findall(r"<script>self\.__next_f\.push\((.*?)\)</script>", page, flags=re.S)
        parts = (json.loads(part) for part in scripts)
        data = "".join(x[1] for x in parts if len(x) > 1 and isinstance(x[1], str))
        clips, _ = json.JSONDecoder().raw_decode(data.split('"videos":', 1)[1])
        print("entry", key, title, "video records", len(clips), flush=True)
        for clip in clips:
            if clip["status"] != 1 or clip["concept_id"] != key or clip.get("deleted_at"):
                continue
            url = clip["video_url"]
            if not re.fullmatch(ALLOWED, url):
                raise ValueError("Unexpected media URL")
            sources.append(dict(entry=key, video=clip["id"], title=title, path=path,
                                url=url, role="other" if key in OTHER else "target"))
        time.sleep(0.4)
    return sources


def download():
    WORK.mkdir(parents=True, exist_ok=True, mode=0o700)
    files = WORK / "media"
    files.mkdir(mode=0o700,exist_ok=True)
    report = []
    for item in records():
        body = fetch(item["url"], 20 * 1024 * 1024)
        if body[4:8] != b"ftyp":
            raise ValueError("Unexpected container")
        digest = sha256(body).hexdigest()
        path = files / (digest + ".mp4")
        if not path.exists():
            path.write_bytes(body)
        report.append(dict(item, sha256=digest, size=len(body)))
        print("download", item["entry"], digest[:10], len(body), flush=True)
        time.sleep(0.4)
    (WORK / "sources.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--authorized-training", action="store_true", required=True,
                        help="Run only for authorized dictionary training in a private workspace")
    parser.parse_args()
    os.umask(0o077)
    download()
