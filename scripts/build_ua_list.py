#!/usr/bin/env python3
"""Refresh the list of Ukrainian brigades' official accounts (group "ua").

Source: the public unit catalogue at militaryland.net. For every brigade page the
first "unit-socials" block holds the brigade's own official links. The result
replaces all group "ua" entries in data/accounts.json; our own brigades (group
"ours") are left untouched and are not duplicated.
"""
import html
import json
import os
import re
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ACC = os.path.join(ROOT, "data", "accounts.json")
BASE = "https://militaryland.net"
INDEXES = [
    "/ukraine/armed-forces/", "/ukraine/armed-forces/mechanized-troops-of-ukraine/",
    "/ukraine/armed-forces/tank-troops-of-ukraine/", "/ukraine/armed-forces/mountain-infantry-of-ukraine/",
    "/ukraine/armed-forces/assault-troops/", "/ukraine/air-assault-forces/", "/ukraine/marine-corps/",
    "/ukraine/national-guard/", "/ukraine/territorial-defense-forces/", "/ukraine/unmanned-systems/",
    "/ukraine/special-troops/", "/ukraine/",
]
# Our brigades are tracked in detail under group "ours".
OURS = {"44th-mechanized-brigade"}
# Left out of the ranking at the owner's request.
EXCLUDE = {"54th-mechanized-brigade", "56th-motorized-brigade"}
# Non-combat formations are left out of the ranking.
SKIP = re.compile(r"support|missile|anti-aircraft|security-and-maintenance|artillery-recon")
PLATFORM = [
    (r"t\.me/", "Telegram", "tg"), (r"youtube\.com/", "YouTube", "yt"), (r"instagram\.com/", "Instagram", "ig"),
    (r"facebook\.com/", "Facebook", "fb"), (r"tiktok\.com/", "TikTok", "tt"), (r"(x|twitter)\.com/", "X", "x"),
    (r"threads\.(net|com)/", "Threads", "th"),
]
TYPES = [  # English title fragment -> Ukrainian abbreviation
    ("Heavy Mechanized", "ОВМБр"), ("Mountain Assault", "ОГШБр"), ("Air Assault", "ОДШБр"),
    ("Airmobile", "ОАеМБр"), ("Airborne", "ОПДБр"), ("Jaeger", "ОЄБр"), ("Jager", "ОЄБр"),
    ("Mechanized", "ОМБр"), ("Motorized", "ОМПБр"), ("Assault", "ОШБр"), ("Marine", "ОБрМП"),
    ("Tank", "ОТБр"), ("Rocket Artillery", "ОРеАБр"), ("Artillery", "ОАБр"),
    ("Territorial Defense", "ОБрТрО"), ("Unmanned Systems", "ОБрБС"), ("Presidential", "ОПБр"),
    ("Public Order Protection", "бр НГУ"), ("Operational", "бр НГУ"),
]


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; pulse-board list builder)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def ua_name(title, path):
    num = re.match(r"(\d+)", title)
    if "Presidential" in title:
        return "Президентська бригада"
    n = num.group(1) if num else ""
    if "/national-guard/" in path:
        return f"{n} бр НГУ"
    for en, ua in TYPES:
        if en in title:
            return f"{n} {ua}"
    return title


def handle_of(url, key):
    u = url.split("?")[0].rstrip("/")
    if key == "fb" and "profile.php" in url:
        m = re.search(r"id=(\d+)", url)
        return "profile.php?id=" + m.group(1) if m else None
    tail = u.split("/")[-1]
    if key == "yt":
        if "/channel/" in u:
            return "channel/" + tail
        tail = urllib.request.unquote(tail)
        return tail if tail.startswith("@") else "@" + tail
    if key == "tt":
        return tail.lstrip("@")
    if key == "th":
        return tail.lstrip("@")
    return urllib.request.unquote(tail)


def main():
    pages = set()
    for p in INDEXES:
        try:
            h = get(BASE + p)
        except Exception as e:
            print("index failed", p, e)
            continue
        for m in re.finditer(r'href="(?:https://militaryland\.net)?(/ukraine/[^"#?]*brigade[^"#?]*/)"', h):
            pages.add(m.group(1))
    pages = sorted(pg for pg in pages if pg.split("/")[3] not in OURS | EXCLUDE and not SKIP.search(pg))
    print("brigade pages:", len(pages))
    if len(pages) < 50:
        print("too few pages, keeping the old list")
        return 1

    out, seen = [], set()
    for pg in pages:
        try:
            h = get(BASE + pg)
        except Exception as e:
            print("page failed", pg, e)
            continue
        t = re.search(r"<h1[^>]*>(.*?)</h1>", h, re.S)
        title = html.unescape(re.sub(r"<[^>]+>", "", t.group(1))).strip() if t else pg
        name = ua_name(title, pg)
        block = re.search(r'<div class="unit-socials">(.*?)</div>', h, re.S)
        if not block:
            continue
        for href in re.findall(r'href="([^"]+)"', block.group(1)):
            href = html.unescape(href)
            for pat, platform, key in PLATFORM:
                if re.search(pat, href):
                    hd = handle_of(href, key)
                    if not hd:
                        break
                    aid = f"{key}:{hd}"
                    if aid in seen:
                        break
                    seen.add(aid)
                    out.append({"id": aid, "group": "ua", "brigade": name, "unit": "Бригада (штаб)", "level": "brigade",
                                "platform": platform, "handle": hd, "url": href.split("?fbclid")[0],
                                "verified": True, "source": BASE + pg, "title_en": title})
                    break
        time.sleep(0.7)

    cfg = json.load(open(ACC, encoding="utf-8"))
    ours = [a for a in cfg["accounts"] if a.get("group", "ours") != "ua"]
    ours_ids = {a["id"] for a in ours}
    cfg["accounts"] = ours + [a for a in out if a["id"] not in ours_ids]
    with open(ACC, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=1)
    print("ua accounts:", len(out), "brigades:", len({a["brigade"] for a in out}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
