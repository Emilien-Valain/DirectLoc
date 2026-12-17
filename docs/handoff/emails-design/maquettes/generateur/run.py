import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from build import email_html, html_to_text, stats  # noqa: E402
from worlds import ALL, Carnet, Defilant  # noqa: E402

OUT = "/home/claude/out/emails"
os.makedirs(OUT, exist_ok=True)

JOBS = [(W, "confirmation") for W in ALL] + [
    (Carnet, "rappel"), (Defilant, "rappel"),
    (Carnet, "merci"), (Defilant, "merci"),
    (Carnet, "annulation"), (Defilant, "annulation"),
]

report = []
for cls, kind in JOBS:
    W = cls()
    html = email_html(W, kind)
    name = f"{kind}-{W.key}"
    open(f"{OUT}/{name}.html", "w").write(html)
    open(f"{OUT}/{name}.txt", "w").write(html_to_text(html))
    s = stats(html)
    report.append({"name": name, "world": W.name, "kind": kind, **s})

json.dump(report, open(f"{OUT}/report.json", "w"), ensure_ascii=False, indent=1)
for r in report:
    print(f"{r['name']:26} {r['bytes']/1024:5.1f} Ko  img={r['images']} ext={r['external']} liens={len(r['links'])} {r['links']}")
