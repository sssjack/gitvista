"""Render GitVista's recorded star-count history. No stargazer identities are fetched."""
import argparse
import json
import math
import os
from datetime import date, timezone, datetime
from pathlib import Path
from urllib.request import Request, urlopen
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent
HISTORY = ROOT / "history.json"
REPOSITORY = "sssjack/gitvista"
THEMES = {
    "light": dict(bg="#ffffff", text="#1f2530", muted="#5b6478", grid="#d8dfea", line="#3f5fd4", area="#3f5fd4"),
    "dark": dict(bg="#1b1e24", text="#e4e6ec", muted="#a9b0c0", grid="#343a48", line="#9aafff", area="#7d95f5")
}

def validate(points):
    dates = [date.fromisoformat(p["date"]) for p in points]
    if not points or any(a >= b for a, b in zip(dates, dates[1:])):
        raise ValueError("History dates must be strictly increasing")
    if any(type(p["stars"]) is not int or p["stars"] < 0 for p in points):
        raise ValueError("Invalid star count")
    return dates

def record(points, today, count):
    dates = validate(points)
    if type(count) is not int or count < 0 or today < dates[-1]:
        raise ValueError("Invalid new observation")
    if count == points[-1]["stars"]:
        return points
    latest = {"date": today.isoformat(), "stars": count}
    return points[:-1] + [latest] if today == dates[-1] else points + [latest]

def fetch_count():
    token = os.environ.get("GH_TOKEN")
    if not token:
        raise RuntimeError("GH_TOKEN is required for refresh")
    req = Request(f"https://api.github.com/repos/{REPOSITORY}",
                  headers={"Authorization": f"Bearer {token}",
                           "Accept": "application/vnd.github+json",
                           "User-Agent": "gitvista-star-history"})
    with urlopen(req, timeout=30) as response:
        result = json.load(response)
    if result.get("full_name", "").lower() != REPOSITORY:
        raise ValueError("Unexpected repository")
    return result["stargazers_count"]

def render(points, colors):
    dates = validate(points)
    stars = [p["stars"] for p in points]
    start, end = dates[0], dates[-1]
    span = max((end-start).days, 1)
    lo, hi = 55, 604
    top, bottom = 119, 309
    peak = max(stars)
    step = max(1, math.ceil(peak / 5))
    maximum = max(step * 5, peak)
    x = lambda d: lo + (hi-lo) * (d-start).days / span
    y = lambda n: bottom - (bottom-top)*n/maximum
    fmt = lambda n: f"{n:.1f}"
    path = f"M {fmt(x(start))} {fmt(y(stars[0]))}"
    for d, n in zip(dates[1:], stars[1:]):
        path += f" H {fmt(x(d))} V {fmt(y(n))}"
    area = path + f" V {bottom} H {lo} Z"
    c = colors
    pieces = [f'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="384" viewBox="0 0 640 384" role="img" aria-labelledby="title desc">',
              f'<title id="title">GitVista GitHub star history</title><desc id="desc">{stars[-1]} stars on {end.isoformat()}. {escape(str(len(points)))} recorded observations since {start.isoformat()}.</desc>',
              f'<rect width="640" height="384" rx="16" fill="{c["bg"]}"/>',
              f'<g font-family="system-ui,Segoe UI,sans-serif" fill="{c["text"]}">',
              f'<text x="32" y="37" font-size="18" font-weight="600">GITVISTA · STAR HISTORY</text>',
              f'<text x="32" y="88" font-size="38" font-weight="700">{stars[-1]:,} <tspan font-size="21" font-weight="500">stars</tspan></text>',
              f'<text x="616" y="84" text-anchor="end" font-size="17" fill="{c["muted"]}">Last recorded {end.isoformat()}</text>']
    for n in range(0, maximum + 1, step):
        yy = fmt(y(n))
        pieces += [f'<line x1="{lo}" x2="{hi}" y1="{yy}" y2="{yy}" stroke="{c["grid"]}"/>',
                   f'<text x="{lo-11}" y="{fmt(y(n)+5)}" text-anchor="end" font-size="18" fill="{c["muted"]}">{n:,}</text>']
    pieces += [f'<path d="{area}" fill="{c["area"]}" opacity=".11"/>',
               f'<path d="{path}" fill="none" stroke="{c["line"]}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>']
    for i, (d, n) in enumerate(zip(dates, stars)):
        if i == 0 or i == len(points)-1 or (len(points) <= 15 and n != stars[i-1]):
            pieces.append(f'<circle cx="{fmt(x(d))}" cy="{fmt(y(n))}" r="4.5" fill="{c["line"]}" stroke="{c["bg"]}" stroke-width="1.6"/>')
    ticks = sorted({start, end, *(start + (end-start)*i//3 for i in (1,2))})
    # Short series need only end labels to avoid duplicate dates.
    if span < 12:
        ticks = sorted({start, end})
    for d in ticks:
        anchor = "start" if d == start else "end" if d == end else "middle"
        pieces.append(f'<text x="{fmt(x(d))}" y="339" text-anchor="{anchor}" font-size="18" fill="{c["muted"]}">{d.strftime("%m-%d" if start.year == end.year else "%Y-%m-%d")}</text>')
    pieces += [f'<text x="32" y="367" font-size="16" fill="{c["muted"]}">Source: GitHub · Recorded counts</text>', '</g></svg>']
    return "\n".join(pieces) + "\n"

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--refresh", action="store_true", help="Read current GitHub count before rendering")
    args = parser.parse_args()
    doc = json.loads(HISTORY.read_text())
    if doc.get("repository") != REPOSITORY:
        raise ValueError("Unexpected history repository")
    points = doc["points"]
    validate(points)
    if args.refresh:
        today = datetime.now(timezone.utc).date()
        points = record(points, today, fetch_count())
    doc["points"] = points
    HISTORY.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n")
    for theme, colors in THEMES.items():
        (ROOT / f"chart-{theme}.svg").write_text(render(points, colors))

if __name__ == "__main__":
    main()
