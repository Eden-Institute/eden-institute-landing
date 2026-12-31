#!/usr/bin/env python3
"""Write the posting sheet (order, caption, credit, disclosure, tagged link) to stdout."""
import json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
hooks = {s["id"]: s for s in json.loads((Path(__file__).parent / "shorts.json").read_text())["shorts"]}
src = (ROOT / "web/lib/hostClips.ts").read_text()
clips = {m[0]: m for m in re.findall(
    r'\{ id: "(\w+)", kind: "\w+", speaker: "([^"]+)", host: "([^"]+)", show: "([^"]+)".*?quote: "([^"]+)".*?sentSample: (\w+).*?file: "(\w+)"', src)}
# Alternates teaching and host endorsements so no week reads as a run of ads; no host twice in one week.
WEEKS = ["U10 E06 U06", "U01 E04 E15", "U03 E08 E01", "U08 E13 E12", "U04 E10 E16",
         "U05 E11 E02", "U07 E09 E03", "U02 E14 E05"]
assert sorted(" ".join(WEEKS).split()) == sorted(hooks) == sorted(clips)
print("# Posting sheet: 24 podcast shorts\n\nThree a week for eight weeks. The Facebook link carries the tag for that one clip, so each short can be measured.\nOn Instagram, end with \"Link in bio\" instead of the link.\n")
for n, w in enumerate(WEEKS, 1):
    print(f"## Week {n}\n")
    for i in w.split():
        _, speaker, host, show, quote, sample, stem = clips[i]
        quote = quote.replace("there's there is", "there is").replace("You've you've", "You've")  # spoken stumbles
        s = hooks[i]
        book = s.get("offer") == "book"
        page, cta = ("back-to-eden", "Read Chapter 1 of Back to Eden free") if book else ("freebies", "Begin with a free week of Eden's Table")
        topic = stem.split("_", 1)[1].lower()
        link = f"https://edeninstitute.health/{page}?utm_source=facebook&utm_medium=social&utm_campaign={topic}&utm_content=post"
        credit = f"From {show}" + ("" if show.endswith(host.split(',')[0]) else f", hosted by {host}") + "."
        disc = f" {host.split(',')[0]} was sent a free sample of Eden's Table; the words are the host's own." if i[0] == "E" and sample == "true" else ""
        print(f"### {s['hook'].replace('*', '')}\n\nFile: `{stem}_short.mp4`\n\n> \"{quote}\" ({speaker})\n>\n> {credit}{disc}\n>\n> {cta}: {link}\n")
