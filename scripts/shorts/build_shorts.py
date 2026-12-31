#!/usr/bin/env python3
"""Build the podcast-clip video shorts (1080x1920) from public/host-clips.

Real recordings only: no synthetic voice and no generated people. Audio-only clips
get the materia medica plates; clips with a face keep the full picture, with the hook
in a band above it so nothing covers a face. Endorsements by a host who was sent a
free sample carry that disclosure on screen for as long as the host is speaking.

  python3 scripts/shorts/build_shorts.py --out DIR --fonts NODE_MODULES [--only U10,E11] [--jobs 2]

Needs ffmpeg, Node with playwright, and @fontsource/playfair-display plus
@fontsource/cormorant-garamond installed under NODE_MODULES.
"""
import argparse, base64, json, math, re, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CLIPS, PLATES = ROOT / "public/host-clips", ROOT / "public/materia-medica"
GREEN, GOLD, CREAM = "#1d3d2e", "#e0b765", "#f3eee5"
END, STEP, FADE = 4.0, 2.4, 0.4  # end card, seconds per plate, crossfade
ENC = ["-c:v", "libx264", "-threads", "2"]


def run(*a):
    subprocess.run([str(x) for x in a], check=True, stdin=subprocess.DEVNULL)


def ff(*a):
    run("ffmpeg", "-v", "error", "-y", *a)


def duration(p):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)]))


def sample_flags():
    """sentSample per clip, read from the site's own clip register."""
    src = (ROOT / "web/lib/hostClips.ts").read_text()
    rows = re.findall(r'\{ id: "(\w+)".*?sentSample: (true|false), permission: (true|false)', src)
    return {i: (s == "true", p == "true") for i, s, p in rows}


def cards(shorts, flags, work, fonts):
    def face(name, f, w, style="normal"):
        d = base64.b64encode((Path(fonts) / "@fontsource" / f).read_bytes()).decode()
        return f"@font-face{{font-family:{name};font-weight:{w};font-style:{style};src:url(data:font/woff2;base64,{d})}}"
    css = (face("P", "playfair-display/files/playfair-display-latin-600-normal.woff2", 600)
           + face("C", "cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff2", 500)
           + face("C", "cormorant-garamond/files/cormorant-garamond-latin-500-italic.woff2", 500, "italic")
           + f"*{{margin:0;box-sizing:border-box}}body{{width:1080px;height:1920px;position:relative;text-align:center;color:{CREAM}}}"
             f"b{{font-weight:600;color:{GOLD}}}.a{{position:absolute;left:0;right:0}}")
    storybook = base64.b64encode((ROOT / "public/showcases/ET_Story_Cover.webp").read_bytes()).decode()
    pages = [("grad", f'<div class="a" style="top:0;height:1340px;background:linear-gradient(180deg,transparent 72%,{GREEN} 99%)"></div>')]
    for s in shorts:
        hook = re.sub(r"\*(.+?)\*", r"<b>\1</b>", s["hook"])
        if "plates" in s:
            h = (f'<div class="a" style="top:0;height:1340px;background:{GREEN}99"></div>'
                 f'<div class="a" style="top:0;height:1240px;padding:0 90px;display:flex;align-items:center;justify-content:center"><div style="font:600 104px/1.14 P;text-wrap:balance">{hook}</div></div>')
        else:
            h = f'<div class="a" style="top:90px;height:220px;padding:0 70px;display:flex;align-items:center;justify-content:center"><div style="font:600 66px/1.18 P;text-wrap:balance">{hook}</div></div>'
        pages.append((s["id"] + "_hook", h))
        disc = "Host was sent a free sample of Eden’s Table" if s["id"][0] == "E" and flags[s["id"]][0] else ""
        pages.append((s["id"] + "_disc", f'<div class="a" style="top:{1745 if "plates" in s else 1775}px;padding:0 72px;text-align:left;font:500 34px C">{disc}</div>'))
        if s.get("offer") == "book":
            offer = ("Back to Eden", "A Biblical Foundation for Herbal Healing", "Read Chapter 1 free")
        else:
            offer = ("Eden’s Table", "Bible-rooted herbal studies for families", "Begin with a free week")
        if "verse" in s:
            top = (f'<div style="font:italic 500 68px/1.28 C;text-wrap:balance">“{s["verse"]}”</div><div style="font:500 44px C;color:{GOLD};margin-top:36px">{s["ref"]}</div>'
                   '<div style="width:120px;height:3px;background:#c69639;margin:80px auto"></div>')
        else:
            top = f'<img src="data:image/webp;base64,{storybook}" style="height:680px;border-radius:14px;margin-bottom:64px"><br>'
        pages.append((s["id"] + "_end", f'<div class="a" style="top:0;height:1920px;background:{GREEN}"></div><div class="a" style="top:220px;height:1240px;padding:0 100px;display:flex;align-items:center;justify-content:center"><div>{top}'
                      f'<div style="font:600 76px P">{offer[0]}</div><div style="font:500 50px/1.3 C;margin-top:22px">{offer[1]}</div><div style="font:600 46px P;color:{GOLD};margin-top:46px">{offer[2]}</div></div></div>'))
    (work / "pages.json").write_text(json.dumps([[str(work / f"{n}.png"), f"<style>{css}</style>{h}"] for n, h in pages]))
    run("node", "-e", """const{chromium}=require('playwright');(async()=>{const b=await chromium.launch(),p=await b.newPage({viewport:{width:1080,height:1920}});
for(const[f,h]of JSON.parse(require('fs').readFileSync(process.argv[1]))){await p.setContent(h);await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:f,omitBackground:true})}await b.close()})().catch(e=>{console.error(e);process.exit(1)})""", work / "pages.json")


def plate(name, crop, work):
    x, y, w, h = crop
    ff("-i", PLATES / f"{name}.webp", "-vf",
       f"crop={w}:{h}:{x}:{y},scale=2160:2680:force_original_aspect_ratio=increase:flags=lanczos,crop=2160:2680,"
       "zoompan=z='1+0.0009*on':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=84:s=1080x1340:fps=30,format=yuv420p",
       *ENC, "-preset", "veryfast", "-crf", "12", work / f"plate_{name}.mp4")


def build(s, work, out):
    src = next(CLIPS.glob(f"{s['id']}_*_9x16.mp4"))
    d = duration(src)
    total = d + END
    names = s.get("plates", [])
    inputs, f = ["-i", src], []
    if names:
        need = math.ceil((d + 0.6 - FADE) / STEP)
        if len(names) < need:
            raise SystemExit(f"{s['id']}: needs {need} plates, has {len(names)}")
        names = names[:need]
        for n in names:
            inputs += ["-i", work / f"plate_{n}.mp4"]
        last = "1:v"
        for i in range(1, len(names)):
            f.append(f"[{last}][{i+1}:v]xfade=duration={FADE}:offset={STEP*i:.2f}[x{i}]")
            last = f"x{i}"
        f.append(f"[{last}]tpad=stop_mode=clone:stop_duration=9,pad=1080:1920:0:0[bg]")
        f.append("[0:v]tpad=stop_mode=clone:stop_duration=9,crop=1080:580:0:1340[low];[bg][low]overlay=0:1340[base]")
    else:
        f.append("[0:v]tpad=stop_mode=clone:stop_duration=9,split=3[p][q][r];[r]crop=1080:60:0:1850,scale=1080:1920[green];"
                 "[p]crop=1080:1520:0:0,scale=864:1216:flags=lanczos[pic];[green][pic]overlay=108:330[a];"
                 "[q]crop=1080:240:0:1520[low];[a][low]overlay=0:1546[base]")
    k = len(names) + 1
    for n in ("grad", s["id"] + "_hook", s["id"] + "_disc", s["id"] + "_end"):
        inputs += ["-loop", "1", "-framerate", "30", "-t", f"{total:.3f}", "-i", work / f"{n}.png"]
    if names:
        f.append(f"[base][{k}]overlay[g];[{k+1}]format=rgba,fade=out:st=2:d=0.4:alpha=1[h];[g][h]overlay[i]")
    else:
        f.append(f"[base][{k+1}]overlay[i]")
    f.append(f"[i][{k+2}]overlay[j];[{k+3}]format=rgba,fade=in:st={d:.3f}:d=0.4:alpha=1[e];[j][e]overlay,format=yuv420p[v]")
    f.append(f"[0:a]afade=out:st={d-0.12:.3f}:d=0.12,apad[au]")
    dst = out / f"{src.name.replace('_9x16.mp4', '')}_short.mp4"
    ff(*inputs, "-filter_complex", ";".join(f), "-map", "[v]", "-map", "[au]", "-t", f"{total:.3f}", "-r", "30",
       *ENC, "-preset", "fast", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", dst)
    print(dst.name, f"{total:.1f}s", f"{dst.stat().st_size/1e6:.1f}MB", flush=True)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--out", required=True, type=Path); a.add_argument("--fonts", required=True)
    a.add_argument("--only", default=""); a.add_argument("--jobs", type=int, default=2)
    a = a.parse_args()
    cfg = json.loads((Path(__file__).parent / "shorts.json").read_text())
    only = set(filter(None, a.only.split(",")))
    shorts = [s for s in cfg["shorts"] if not only or s["id"] in only]
    flags = sample_flags()
    blocked = [s["id"] for s in shorts if not flags[s["id"]][1]]
    if blocked:
        raise SystemExit(f"No host permission recorded for: {blocked}")
    a.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as t, ThreadPoolExecutor(a.jobs) as ex:
        work = Path(t)
        cards(shorts, flags, work, a.fonts)
        used = {n for s in shorts for n in s.get("plates", [])}
        list(ex.map(lambda n: plate(n, cfg["plates"][n], work), used))
        list(ex.map(lambda s: build(s, work, a.out), shorts))


if __name__ == "__main__":
    main()
