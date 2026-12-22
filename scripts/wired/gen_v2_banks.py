"""Build the Wired quiz v2 banks (supabase/functions/_shared/wired-banks/*-v2.json) from the approved v1 banks.

Source: Eden's Table (Homeschool Curriculum)/Projects/New Projects Lane/Wired_Quiz_v2_Redesign.md, "Build spec for
Lane 2" (approved 2026-12-09). Same moments and how-often items as v1, answered most / least; the grades 3-5 Ponderer
s12 option rewritten in every band; a "Would [Nickname] rather...?" statement bank (9 rounds, the question grid) for every
child band (none for the teen form: her tap 12/9 19:12 "skip it for teens"; none for the adult set). Page 2 of her review
(1XDfJ5yoRxDS8TwWgNspFB, Send 2026-12-09 19:12 CT) approved every statement bank, the Ponderer rewrites and the 10-point
line. Anything still waiting on her is listed in the bank's `pending`, and a bank with a pending item must never be
activated (src/test/wiredV2Banks.test.ts).

Run from the repo root:  python scripts/wired/gen_v2_banks.py
"""
import json
from pathlib import Path

BANKS = Path("supabase/functions/_shared/wired-banks")
GRID = [  # the question grid: rows, columns, one diagonal set (each wiring 3 times, no pair twice)
    ("storyteller", "organizer", "designer"),
    ("maker", "psalmist", "connector"),
    ("ponderer", "cultivator", "seeker"),
    ("storyteller", "maker", "ponderer"),
    ("organizer", "psalmist", "cultivator"),
    ("designer", "connector", "seeker"),
    ("storyteller", "psalmist", "seeker"),
    ("organizer", "connector", "ponderer"),
    ("designer", "maker", "cultivator"),
]
# Grades 3-5 (APPROVED 12/9 6:55 PM CT, review page WpKtCjUribNRUcXSAyAFJR), round by round in GRID order.
G35 = [
    ("hear one more chapter of a read-aloud", "solve a tricky riddle or puzzle", "draw a map of a made-up land"),
    ("build a fort out of boxes and blankets", "learn a new song by ear", "plan a game for the whole family"),
    ("sit somewhere quiet and just think", "look for bugs and birds in the yard", "ask a big question about God"),
    ("make up a story and tell it out loud", "take apart an old gadget to see inside", "work out a problem alone before asking anyone"),
    ("sort a messy drawer into neat groups", "drum a beat on the table", "plant seeds and watch them grow"),
    ("rearrange a room so it looks just right", "help a younger child who is stuck", "talk about whether a character did the right thing"),
    ("write a letter or a funny story", "play or sing along with music", "wonder out loud why God made something the way He did"),
    ("keep score and figure out who is winning", "work on a project with a friend", "spend an afternoon alone in a cozy spot"),
    ("design a Lego build with no instructions", "help cook supper, measuring and stirring", "take care of a pet or a farm animal"),
]
# APPROVED 12/9 19:12 (review page 2): changes from grades 3-5, (round, wiring) -> text.
K2_CHANGES = {
    (1, "organizer"): "put together a puzzle",
    (4, "maker"): "dig, pour and mix in the sandbox or kitchen",
    (4, "ponderer"): "play quietly by themselves for a long time",
    (5, "organizer"): "sort toys into groups",
    (6, "connector"): "play pretend with a friend",
    (6, "seeker"): "ask whether someone in a story was being good or bad",
    (7, "storyteller"): "look at books on their own for a long time",
    (8, "organizer"): "count things, like stairs or cars",
    (9, "designer"): "build a tall tower out of blocks",
    (9, "cultivator"): "feed a pet or pet an animal",
}
G68_CHANGES = {
    (1, "storyteller"): "read one more chapter of a good book",
    (2, "maker"): "build something real with tools",
    (5, "organizer"): "organize a messy space so it works better",
    (8, "organizer"): "work out the best strategy in a game",
    (9, "designer"): "design something on paper or a computer",
}
G912 = [
    ("read or write something just for fun", "solve a hard logic problem or puzzle", "design a room, a poster or a page"),
    ("build, fix or repair something real", "learn a new song on an instrument", "plan an event with friends"),
    ("take a long walk alone to think", "go hiking, fishing or camping", "talk about what they believe and why"),
    ("debate a topic with someone who disagrees", "play a sport or train hard at something physical", "set personal goals and track them"),
    ("make a budget or a plan that works", "make a playlist for every mood", "grow a garden or raise animals"),
    ("take photos or film something beautiful", "mentor or help a younger kid", "read about how other people found their purpose"),
    ("write a story, a blog post or a speech", "play or sing with others", "ask the hard questions in Bible study"),
    ("figure out how something works, like code or a machine", "work on a team project", "spend an evening alone recharging"),
    ("sketch or design a build before starting", "cook a full meal from scratch", "care for animals or work outdoors"),
]
# Moment 12, option c (Ponderer): reading counts only for Storyteller. g35 approved 12/9 6:55 PM, the rest 12/9 19:12.
PONDERER_S12 = {
    "k2": "daydream, or lie down and simply think",
    "g35": "lie on the bed and think, or sit quietly and daydream",
    "g68": "sit and think things over, or daydream",
    "g912": "reflect, set goals for themselves, or just think things through",
    "teen": "reflect, set goals for yourself, or just think things through",
    "adult": "get time alone to think or reflect",
}
INSTR_DRAFT = {   # most / least wording of the approved v1 instructions: APPROVED on her go tap, L2 2026-12-09 ~20:00 CT
    "child": "Think about your child over the past month. For each moment, tap the answer that sounds MOST like your child right now, then the one that sounds LEAST like them. There are no wrong answers: every choice is a strength.",
    "teen": "Think about yourself over the past month. For each moment, tap the answer that sounds MOST like you right now, then the one that sounds LEAST like you. There are no wrong answers: every choice is a strength.",
    "adult": "This part is about you, not your child. Think about yourself over the past month. For each moment, tap the answer that sounds MOST like you right now, then the one that sounds LEAST like you. There are no wrong answers: every choice is a strength.",
}
PROMPT_CHILD = "Would {name} rather...?"
# The seed migration already ran in production with this wording; 20261222170000_wired_v2_prompt_question_mark.sql
# adds the "?". An applied migration never changes, so the seed keeps it.
SEED_PROMPT_CHILD = "Would {name} rather..."
LINE = 10   # the clear-lead line (same 10 as the Renaissance rule), APPROVED 12/9 19:12


def rounds(prefix, texts, changes=None):
    out = []
    for i, (wirings, row) in enumerate(zip(GRID, texts), start=1):
        opts = []
        for j, (d, t) in enumerate(zip(wirings, row)):
            t = (changes or {}).get((i, d), t)
            opts.append({"id": f"{prefix}-r{i}{'abc'[j]}", "domain": d, "text": t})
        out.append({"id": f"{prefix}-r{i}", "options": opts})
    return out


def v2(v1name, kind, statements=None, prompt=PROMPT_CHILD, pending=()):
    b = json.loads((BANKS / f"{v1name}-v1.json").read_text(encoding="utf-8"))
    out = {"version": f"{v1name}-v2", "set_kind": b["set_kind"], "answering": "most_least",
           "approved_at": "2026-12-09", "source": "Wired_Quiz_v2_Redesign.md (from " + b.get("source", v1name + "-v1") + ")"}
    for k in ("weights", "intro"):
        if k in b:
            out[k] = b[k]
    out["instructions"] = INSTR_DRAFT[kind]
    for k in ("frequency_stem", "scale", "scenarios", "frequency", "teaching_style"):
        if k in b:
            out[k] = b[k]
    pend = []   # everything approved: page 2 (19:12) + the screen words on her go tap (~20:00)
    s12 = next(o for s in out["scenarios"] if s["id"].endswith("-s12") for o in s["options"] if o["domain"] == "ponderer")
    s12["text"] = PONDERER_S12[v1name]
    if statements:
        out["tiebreak"] = {"line": LINE, "max_questions": 3, "prompt": prompt, "rounds": statements}
    pend.extend(pending)
    out["pending"] = pend
    return out


banks = [
    v2("k2", "child", rounds("k2w", G35, K2_CHANGES)),
    v2("g35", "child", rounds("g35w", G35)),
    v2("g68", "child", rounds("g68w", G35, G68_CHANGES)),
    v2("g912", "child", rounds("g912w", G912)),
    v2("teen", "teen"),    # no tie-breaker for the teen's own form (her tap 12/9 19:12)
    v2("adult", "adult"),  # no tie-breaker for her own questions (spec item 4)
]
for b in banks:
    (BANKS / f"{b['version']}.json").write_text(json.dumps(b, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(b["version"], len(b["pending"]), "pending")

# The seed migration: every v2 bank INACTIVE (going live is a separate activation step on Camila's go).
MIG = Path("supabase/migrations/20261210010000_wired_v2_seed_banks.sql")
parts = ["""-- ============================================================================
-- Wired quiz v2 (2026-12-09): seed the six v2 banks, INACTIVE.
--
-- Generated by scripts/wired/gen_v2_banks.py from supabase/functions/_shared/wired-banks/*-v2.json
-- (Wired_Quiz_v2_Redesign.md, "Build spec for Lane 2"). v1 stays active: nothing a family sees changes
-- until a separate activation migration flips active, on Camila's go. A bank whose `pending` list is not
-- empty must never be activated (src/test/wiredV2Banks.test.ts).
-- Idempotent: an existing version is left exactly as it is (on conflict do nothing).
-- ============================================================================
"""]
for b in banks:
    body = json.dumps(b, ensure_ascii=False, separators=(",", ":")).replace(json.dumps(PROMPT_CHILD), json.dumps(SEED_PROMPT_CHILD))
    assert "$bank$" not in body
    parts.append(f"insert into public.wired_question_banks (version, set_kind, bank, active, approved_at)\n"
                 f"values ('{b['version']}', '{b['set_kind']}', $bank${body}$bank$::jsonb, false, '2026-12-09')\n"
                 f"on conflict (version) do nothing;\n")
MIG.write_text("\n".join(parts), encoding="utf-8", newline="\n")
print("wrote", MIG)

# The child's turn (grades 3-5, spec item 6): the APPROVED grades 3-5 statement bank, 9 rounds read aloud as
# "Would you rather...?", one tap each (+1 per pick). Its own folder, so the v1 / v2 bank lists never pick it up.
KID = {"version": "g35-kid-v1", "set_kind": "g3_5", "kind": "kid_turn", "approved_at": "2026-12-09",
       "source": "Wired_Quiz_v2_Redesign.md (grades 3-5 statement bank, approved 12/9 6:55 PM CT)",
       "prompt": "Would you rather...?", "rounds": rounds("g35k", G35)}
(BANKS / "kid").mkdir(exist_ok=True)
(BANKS / "kid" / "g35-kid-v1.json").write_text(json.dumps(KID, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
print("wrote kid/g35-kid-v1.json")
