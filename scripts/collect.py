#!/usr/bin/env python3
"""Collect public follower counts for the accounts in data/accounts.json.

Writes today's values into data/history.json (one snapshot per UTC day, a rerun
replaces it) and a per-account report into data/status.json.

Only public pages and official APIs are used. A platform that refuses or changes
its page simply yields no value for that day; the site carries the last known
value forward.

Optional environment variable:
  YT_API_KEY  YouTube Data API v3 key (more reliable than reading the page).
"""
import datetime as dt
import gzip
import html
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")


def get(url, headers=None, timeout=25):
    h = {"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", "Accept-Encoding": "gzip"}
    h.update(headers or {})
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        body = r.read()
        if r.headers.get("Content-Encoding") == "gzip":
            body = gzip.decompress(body)
        return body.decode("utf-8", "replace")


def num(s):
    """'1.34K' -> 1340, '2,202,483' -> 2202483, '5 312' -> 5312, '2,86 тис.' -> 2860."""
    if s is None:
        return None
    s = html.unescape(str(s)).strip().replace(" ", " ").replace(" ", " ")
    m = re.search(r"([\d][\d\s.,]*)\s*(K|M|B|тис\.?|млн)?", s, re.I)
    if not m:
        return None
    digits, suf = m.group(1).strip(), (m.group(2) or "").lower()
    if suf:
        v = float(digits.replace(" ", "").replace(",", "."))
        mult = {"k": 1e3, "тис": 1e3, "тис.": 1e3, "m": 1e6, "млн": 1e6, "b": 1e9}[suf]
        return int(round(v * mult))
    return int(re.sub(r"[^\d]", "", digits))


def meta(page, prop):
    m = re.search(r'<meta[^>]+(?:property|name)="%s"[^>]+content="([^"]*)"' % re.escape(prop), page)
    return html.unescape(m.group(1)) if m else None


# ---------------------------------------------------------------- platforms

def telegram(a):
    out = {}
    page = get("https://t.me/" + urllib.parse.quote(a["handle"]))
    m = re.search(r'tgme_page_extra">\s*([\d\s,]+)\s*(subscribers|members)', page)
    if m:
        out["f"] = num(m.group(1))
    s = get("https://t.me/s/" + urllib.parse.quote(a["handle"]))
    if "f" not in out:
        m = re.search(r'counter_value">([^<]+)</span>\s*<span class="counter_type">subscribers', s)
        if m:
            out["f"] = num(m.group(1))
    views = [num(v) for v in re.findall(r'tgme_widget_message_views">([^<]+)<', s)]
    views = [v for v in views if v is not None]
    if views:
        out["pv"] = int(round(sum(views) / len(views)))
    return out


def youtube(a):
    key = os.environ.get("YT_API_KEY")
    if key:
        sel = {"id": a["handle"].split("/", 1)[1]} if a["handle"].startswith("channel/") else {"forHandle": a["handle"]}
        q = urllib.parse.urlencode({"part": "statistics", **sel, "key": key})
        d = json.loads(get("https://www.googleapis.com/youtube/v3/channels?" + q))
        st = (d.get("items") or [{}])[0].get("statistics") or {}
        out = {}
        if "subscriberCount" in st:
            out["f"] = int(st["subscriberCount"])
        if "viewCount" in st:
            out["tv"] = int(st["viewCount"])
        if "videoCount" in st:
            out["vc"] = int(st["videoCount"])
        if out:
            return out
    page = get("https://www.youtube.com/%s/about" % urllib.parse.quote(a["handle"], safe="@/"), {"Cookie": "CONSENT=YES+1"})
    out = {}
    for pat, k in ((r'"subscriberCountText":"([^"]*)"', "f"), (r'"viewCountText":"([^"]*)"', "tv"),
                   (r'"videoCountText":"([^"]*)"', "vc")):
        m = re.search(pat, page)
        if m:
            out[k] = num(m.group(1))
    if "f" not in out:
        m = re.search(r'"content":"([^"]*subscribers)"', page)
        if m:
            out["f"] = num(m.group(1))
    return out


def instagram(a):
    page = get("https://www.instagram.com/%s/" % a["handle"])
    d = meta(page, "og:description") or meta(page, "description") or ""
    m = re.search(r"([\d.,\sKMB]+)\s*(Followers|читач)", d, re.I)
    return {"f": num(m.group(1))} if m else {}


def threads(a):
    page = get("https://www.threads.net/@%s" % a["handle"])
    d = meta(page, "og:description") or meta(page, "description") or ""
    m = re.search(r"([\d.,\sKMB]+)\s*(Followers|читач)", d, re.I)
    return {"f": num(m.group(1))} if m else {}


def facebook(a):
    page = get("https://www.facebook.com/" + a["handle"], {"Accept-Language": "uk-UA,uk;q=0.9"})
    d = meta(page, "description") or meta(page, "og:description") or ""
    m = re.search(r"([\d\s.,]+)\s*(читач|followers)", d, re.I)
    if not m:
        m = re.search(r'"text":"([\d\s.,KM]+)\s*(?:followers|читач)', page, re.I)
    return {"f": num(m.group(1))} if m else {}


def tiktok(a):
    page = get("https://www.tiktok.com/@" + urllib.parse.quote(a["handle"]))
    out = {}
    for pat, k in ((r'"followerCount":(\d+)', "f"), (r'"heartCount":(\d+)', "likes"), (r'"videoCount":(\d+)', "vc")):
        m = re.search(pat, page)
        if m:
            out[k] = int(m.group(1))
    return out


COLLECTORS = {"Telegram": telegram, "YouTube": youtube, "Instagram": instagram,
              "Threads": threads, "Facebook": facebook, "TikTok": tiktok}
# Facebook and Instagram refuse automated reads from GitHub's servers (2026-12-02),
# so they are not requested here; their numbers are updated by hand or via the Meta API.
SKIP = {"Facebook", "Instagram", "X"}


def main():
    cfg = json.load(open(os.path.join(DATA, "accounts.json"), encoding="utf-8"))
    hist_path = os.path.join(DATA, "history.json")
    hist = json.load(open(hist_path, encoding="utf-8"))
    today = dt.datetime.utcnow().strftime("%Y-%m-%d")
    values, report = {}, {}
    for a in cfg["accounts"]:
        fn = COLLECTORS.get(a["platform"])
        if a["platform"] in SKIP:
            report[a["id"]] = {"ok": False, "manual": True, "error": "оновлюється вручну"}
            continue
        if not fn:
            report[a["id"]] = {"ok": False, "error": "платформа без публічного лічильника"}
            continue
        try:
            v = {k: x for k, x in fn(a).items() if x is not None}
            if v.get("f") is not None:
                values[a["id"]] = v
                report[a["id"]] = {"ok": True}
            else:
                report[a["id"]] = {"ok": False, "error": "лічильник не знайдено на сторінці"}
        except Exception as e:  # network refusals, layout changes
            report[a["id"]] = {"ok": False, "error": type(e).__name__ + ": " + str(e)[:120]}
        time.sleep(1.5)

    # Keep values already stored for today (e.g. added by hand) and overlay the new ones.
    old = next((s for s in hist["snapshots"] if s["date"] == today), None)
    snaps = [s for s in hist["snapshots"] if s["date"] != today]
    if old:
        merged = old.get("v", {})
        for k, v in values.items():
            merged.setdefault(k, {}).update(v)
        values = merged
    if values:
        snaps.append({"date": today, "source": "auto" if not old else old.get("source", "auto"), "v": values})
    snaps.sort(key=lambda s: s["date"])
    hist["snapshots"] = snaps
    with open(hist_path, "w", encoding="utf-8") as f:
        json.dump(hist, f, ensure_ascii=False, separators=(",", ":"))
    status = {"at": dt.datetime.utcnow().replace(microsecond=0).isoformat() + "Z",
              "ok": sum(1 for r in report.values() if r["ok"]), "total": len(report), "accounts": report}
    with open(os.path.join(DATA, "status.json"), "w", encoding="utf-8") as f:
        json.dump(status, f, ensure_ascii=False, indent=1)
    print("collected %d/%d" % (status["ok"], status["total"]))
    for k, r in report.items():
        if not r["ok"]:
            print("  miss", k, r.get("error"))


if __name__ == "__main__":
    sys.exit(main())
