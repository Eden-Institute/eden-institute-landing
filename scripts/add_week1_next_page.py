"""Add a "Week 2 is next" page to the end of each free Week 1 Teacher's Guide PDF.

Run from the repo root:  python scripts/add_week1_next_page.py
Needs PyMuPDF (pip install pymupdf). Safe to run again: an end page this script added before is
removed first, so the file always ends with exactly one.

WHY (Lane 2, 2026-12-19, live data 11/4-12/18): the free week happens in these PDFs, not on the
web page. 165 families opened /freebies/<band>-week-1 in 45 days and 99 of them opened or saved a
file, but only 4 ever reached a Starter page, and the page's Week 2 box got 0 clicks across three
designs (a small bottom line to 11/20, a "When you finish Friday" box to 12/12, the box under the
files since 12/12: 0 of 16). The page is a one-visit stop on sign-up day; nobody is ready to buy
Week 2 before teaching Week 1. Until now the Teacher's Guide ended on Friday's garden activity with
no link at all, so the parent who finished the week had nothing pointing to what comes next.

The wording is the site's approved Week 2 box (web/components/FreeWeekDownloads.astro) and
STARTER_CREDIT_NOTE (web/lib/compareOptions.ts). src/test/week1NextPage.test.ts re-reads both and
fails if this page drifts from them. Standard PDF fonts only (Times, Helvetica), no images.
"""
import pathlib
import re
import sys

import fitz  # PyMuPDF

ROOT = pathlib.Path(__file__).resolve().parent.parent
LM = ROOT / "public" / "lead-magnets"

# Marks a page this script made, so a re-run replaces it instead of stacking a second one.
MARKER = "utm_content=" + "{band}_w1_tg_end"


def tag(band: str, path: str) -> str:
    # eden-link-tagging: a link that leaves the site carries source / medium / campaign / content.
    # medium=print: the closest standard medium for a file families download and print.
    return (
        f"https://edeninstitute.health{path}?utm_source=freebies&utm_medium=print"
        f"&utm_campaign=free_week_1&utm_content={band}_w1_tg_end"
    )


def credit_note() -> str:
    src = (ROOT / "web" / "lib" / "compareOptions.ts").read_text(encoding="utf-8")
    m = re.search(r'export const STARTER_CREDIT_NOTE = "([^"]+)"', src)
    if not m:
        sys.exit("STARTER_CREDIT_NOTE not found in web/lib/compareOptions.ts")
    return m.group(1)


BANDS = {
    "sprouts": {
        "file": "hs-sprouts-w1-tg-lavender.pdf",
        "next": "chamomile",
        # Word for word from FreeWeekDownloads.astro (Sprouts nextStory).
        "story": (
            "In Week 2's story, Gracie pricks her finger in the garden, and the little cut starts to close "
            "before anyone can help. How did her body know what to do? That's the question you'll talk "
            "about together."
        ),
        "path": "/starter",
    },
    "seedlings": {
        "file": "hs-seedlings-w1-tg-elderberry.pdf",
        "next": "tulsi",
        # From FreeWeekDownloads.astro (Seedlings nextStory). "the last file above" points at the web
        # page, so here it names the file instead. NEW WORDING: needs Camila's OK (draft PR).
        "story": (
            "You already have the story for Week 2! It's Be Still, the read-aloud that came with this "
            "free week, where Manny comes home from a long summer with a hard question. The lessons that "
            "go with it are in Weeks 1 to 9."
        ),
        "path": "/starter/seedlings",
    },
}

BARK = (0.150, 0.120, 0.090)        # --eden-bark 30 25% 12%
GOLD = (0.775, 0.638, 0.225)        # --eden-gold 40 55% 50%
GOLD_INK = (0.496, 0.408, 0.144)    # --eden-gold-ink 40 55% 32%
SAGE_INK = (0.272, 0.368, 0.304)    # --eden-sage-ink 140 15% 32%
BUTTON = (0.180, 0.239, 0.196)      # #2E3D32, the site's button
BUTTON_TEXT = (0.980, 0.973, 0.953) # #FAF8F3


def centered(page, y, text, font, size, color, width=432):
    x0 = (page.rect.width - width) / 2
    rect = fitz.Rect(x0, y, x0 + width, y + 400)
    # insert_textbox returns the unused height (negative when the text does not fit).
    left = page.insert_textbox(rect, text, fontname=font, fontsize=size, color=color, align=fitz.TEXT_ALIGN_CENTER, lineheight=1.35)
    if left < 0:
        sys.exit(f"text did not fit: {text[:40]}")
    return y + (400 - left)


def build(band: str) -> None:
    cfg = BANDS[band]
    path = LM / cfg["file"]
    doc = fitz.open(path)
    marker = MARKER.format(band=band)
    # Remove an end page this script added on an earlier run.
    while len(doc) > 1 and any(marker in (l.get("uri") or "") for l in doc[-1].get_links()):
        doc.delete_page(-1)

    w, h = doc[0].rect.width, doc[0].rect.height
    # White page, no background fill: families print the Teacher's Guide, and a full-page fill wastes ink.
    page = doc.new_page(width=w, height=h)

    y = 150
    y = centered(page, y, "WHAT COMES NEXT", "helv", 11, GOLD_INK)
    y = centered(page, y + 14, f"Week 2 is {cfg['next']}", "tibo", 34, BARK)
    page.draw_line((w / 2 - 24, y + 14), (w / 2 + 24, y + 14), color=GOLD, width=1)
    y = centered(page, y + 36, cfg["story"], "helv", 13, BARK)
    y = centered(page, y + 14, f"Weeks 1 to 9 are a $39 instant download. {credit_note()}", "helv", 13, BARK)

    url = tag(band, cfg["path"])
    bw, bh = 260, 46
    btn = fitz.Rect((w - bw) / 2, y + 28, (w + bw) / 2, y + 28 + bh)
    page.draw_rect(btn, color=None, fill=BUTTON)
    page.insert_textbox(btn + (0, 14, 0, 0), "Get Weeks 1 to 9 for $39", fontname="helv", fontsize=14, color=BUTTON_TEXT, align=fitz.TEXT_ALIGN_CENTER)
    page.insert_link({"kind": fitz.LINK_URI, "from": btn, "uri": url})

    # For a printed copy: the address to type, linked as well.
    printed = f"edeninstitute.health{cfg['path']}"
    y2 = centered(page, btn.y1 + 16, printed, "helv", 11, SAGE_INK)
    tw = fitz.get_text_length(printed, fontname="helv", fontsize=11)
    page.insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect((w - tw) / 2, btn.y1 + 14, (w + tw) / 2, y2), "uri": url})

    # Build the whole file in memory, then write it once: no temp file can be left in public/.
    data = doc.tobytes(garbage=3, deflate=True)
    doc.close()
    path.write_bytes(data)
    print(f"{cfg['file']}: end page added, link {url}")


if __name__ == "__main__":
    for b in BANDS:
        build(b)
