#!/usr/bin/env python3
"""Build the published site into an output folder.

Copies the site files, then writes one small page per event at
e/<event-id>/index.html. Each is the normal site page with that event's
title, description and poster in the social-preview tags, so links shared
on Facebook, Messenger or by text show the poster. The page opens the
event's pop-up when it loads.

Usage: python scripts/build_site.py _site
"""
import datetime
import html
import re
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP = {".git", ".github", "scripts", "worker", "README.md", "_site"}
MARKER = "<!--SOCIAL-->"


def site_url() -> str:
    cname = ROOT / "CNAME"
    if cname.exists() and cname.read_text().strip():
        return "https://" + cname.read_text().strip().rstrip("/")
    return "https://fortsmith.github.io/events"


def parse(s):
    if not s:
        return None, True
    if "T" in s:
        return datetime.datetime.fromisoformat(s), False
    return datetime.datetime.fromisoformat(s + "T00:00"), True


def fmt_day(d):
    return f"{d:%a}, {d:%b} {d.day}"


def fmt_time(d):
    h = d.hour % 12 or 12
    ampm = "a.m." if d.hour < 12 else "p.m."
    return f"{h}:{d:%M} {ampm}"


def when_label(ev):
    start, all_day = parse(ev.get("start"))
    if not start:
        return ""
    label = fmt_day(start)
    if not all_day:
        label += " · " + fmt_time(start)
    end, _ = parse(ev.get("end"))
    if end and end.date() > start.date():
        label += " – " + fmt_day(end)
    return label


def social_tags(base, url, title, description, image, site_name="Are You Going?"):
    e = lambda v: html.escape(v or "", quote=True)
    tags = [
        f'<link rel="canonical" href="{e(url)}">',
        '<meta property="og:type" content="website">',
        f'<meta property="og:site_name" content="{e(site_name)}">',
        f'<meta property="og:url" content="{e(url)}">',
        f'<meta property="og:title" content="{e(title)}">',
        f'<meta property="og:description" content="{e(description)}">',
        f'<meta property="og:image" content="{e(image)}">',
        '<meta name="twitter:card" content="summary_large_image">',
    ]
    return "\n".join(tags)


def main(out_dir: str):
    out = Path(out_dir).resolve()
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)

    for item in ROOT.iterdir():
        if item.name in SKIP:
            continue
        dest = out / item.name
        if item.is_dir():
            shutil.copytree(item, dest)
        else:
            shutil.copy2(item, dest)

    base = site_url()
    template = (ROOT / "index.html").read_text(encoding="utf-8")
    data = json.loads((ROOT / "data" / "events.json").read_text(encoding="utf-8"))
    site_name = data.get("site", {}).get("name", "Are You Going?")
    tagline = data.get("site", {}).get("tagline", "Everything happening in Fort Smith, in one place.")

    # Home page: site-wide preview.
    home = template.replace(
        MARKER, social_tags(base, base + "/", site_name + " · Fort Smith events", tagline, base + "/icon-512.png", site_name), 1
    )
    (out / "index.html").write_text(home, encoding="utf-8")
    # Unknown addresses (e.g. a deleted event's link) fall back to the main page.
    (out / "404.html").write_text(template.replace("<head>", '<head>\n<base href="/">', 1), encoding="utf-8")

    count = 0
    for ev in data.get("events", []):
        ev_id = ev.get("id")
        if not ev_id or "/" in ev_id or ev_id.startswith("."):
            continue
        url = f"{base}/e/{ev_id}/"
        title = ev.get("title") or site_name
        parts = [when_label(ev), ev.get("venue")]
        description = " · ".join(p for p in parts if p)
        image = f"{base}/{ev['poster']}" if ev.get("poster") else base + "/icon-512.png"

        page = template.replace("<head>", '<head>\n<base href="/">', 1)
        page = re.sub(
            r"<title>.*?</title>",
            lambda m: f"<title>{html.escape(title)} · {html.escape(site_name)}</title>",
            page,
            count=1,
        )
        page = page.replace(MARKER, social_tags(base, url, title, description, image, site_name), 1)
        page = page.replace("<body>", f'<body data-event="{html.escape(ev_id, quote=True)}">', 1)

        dest = out / "e" / ev_id
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "index.html").write_text(page, encoding="utf-8")
        count += 1

    print(f"Built site in {out} with {count} event pages.")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "_site")
