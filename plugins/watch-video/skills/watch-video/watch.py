# Copyright (C) 2026 Yunus Gülcü
# SPDX-License-Identifier: GPL-3.0-only
# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.2"]
# ///
"""Turn a video into a storyboard: one screenshot per screen, with what was said over it."""
import argparse
import html
import re
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np

FPS = 4  # samples compared per second; a screen shown for less than two samples can be missed
SIDE, TILE = 256, 8  # samples are squashed to SIDE x SIDE grey pixels and compared in TILE x TILE tiles
NOISE = 16  # grey levels a pixel may drift through video compression alone
SAMPLE = f"fps={FPS}:eof_action=pass"  # pass: a last frame that is held still counts
PATIENCE = 2 * FPS  # a picture that never settles (scrolling, animation) gets a shot this often
TIME = r"(?:(\d+):)?(\d+):(\d+)[.,](\d+)"


def run(*cmd):
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")


def download(url, out, lang):
    """Fetch the video and its subtitles; a second run on the same folder reuses them."""
    got = run(
        "yt-dlp", "--encoding", "utf-8", "--no-playlist", "--ignore-errors", "-S", "res:1080",
        "--write-subs", "--write-auto-subs", "--sub-langs", f"{lang}.*", "--sub-format", "vtt/srt",
        "-o", str(out / "%(id)s.%(ext)s"), "--no-simulate", "--print", "after_move:filepath", "--", url,
    )  # fmt: skip
    if not got.stdout.strip():
        sys.exit(f"Download failed:\n{got.stderr.strip()}")
    video = Path(got.stdout.strip().splitlines()[-1])
    # The shortest name is the plain language, where written subtitles win over automatic ones.
    subs = sorted((f for f in out.iterdir() if f.stem.startswith(f"{video.stem}.") and f.suffix in (".vtt", ".srt")), key=lambda f: len(f.name))
    return video, subs[0] if subs else None


def samples(video):
    """Yield the video as small grey pictures, FPS per second, one in memory at a time."""
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-i", str(video), "-map", "0:V:0",
           "-vf", f"{SAMPLE},scale={SIDE}:{SIDE}:flags=area,format=gray", "-f", "rawvideo", "-"]  # fmt: skip
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as p:
        while len(raw := p.stdout.read(SIDE * SIDE)) == SIDE * SIDE:
            yield np.frombuffer(raw, np.uint8).astype(np.int16)
    if p.returncode:
        sys.exit(f"ffmpeg could not read {video}")


def differ(a, b):
    """Percent of the tiles that changed. Tiles, because a menu of thin text changes few pixels but many tiles."""
    grid = SIDE // TILE
    changed = (np.abs(a - b) > NOISE).reshape(grid, TILE, grid, TILE).sum(axis=(1, 3))
    return 100 * np.mean(changed >= 2)


def find_shots(pictures, change):
    """Return ([(first sample of the screen, sample to save)], sample count).

    A new screen is one where more than `change` percent of the picture differs from the last shot.
    It is saved once it holds still, so a half-loaded page or a fade is not what gets kept.
    """
    shots, shot, before, since, n = [], None, None, None, -1
    for n, now in enumerate(pictures):
        if shot is not None and differ(shot, now) <= change:
            since = None
        else:
            since = n if since is None else since
            if shot is None or differ(before, now) <= change / 4 or n - since >= PATIENCE:
                shots.append((since, n))
                shot, since = now, None
        before = now
    if since is not None:
        shots.append((since, n))
    return shots, n + 1


def save_shots(video, folder, picks):
    """Write the picked samples at full size, in one pass over the video."""
    folder.mkdir(exist_ok=True)
    for old in folder.glob("shot-*.jpg"):
        old.unlink()
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-i", str(video)]
    for i in range(0, len(picks), 50):  # ffmpeg refuses an expression of about 100 terms
        wanted = "+".join(f"eq(n,{n})" for n in picks[i : i + 50])
        cmd += ["-map", "0:V:0", "-vf", f"{SAMPLE},select='{wanted}'", "-fps_mode", "passthrough",
                "-q:v", "2", "-start_number", str(i + 1), str(folder / "shot-%03d.jpg").replace("\\", "/")]  # fmt: skip
    done = run(*cmd)
    if done.returncode or len(list(folder.glob("shot-*.jpg"))) != len(picks):
        sys.exit(f"ffmpeg could not save the shots:\n{done.stderr.strip()}")


def read_cues(path):
    """Read SRT or VTT into [(start, end, text)]."""
    cues, last = [], None
    for block in re.split(r"\n\s*\n", path.read_text(encoding="utf-8-sig", errors="replace")):
        head, *rest = re.split(rf"{TIME}\s*-->\s*{TIME}.*", block, maxsplit=1)
        if not rest:
            continue
        h1, m1, s1, f1, h2, m2, s2, f2, text = rest
        start, end = (int(h or 0) * 3600 + int(m) * 60 + float(f"{s}.{f}") for h, m, s, f in ((h1, m1, s1, f1), (h2, m2, s2, f2)))
        lines = []
        for line in text.splitlines():
            line = html.unescape(re.sub(r"<[^>]*>", "", line)).strip()
            if line and line != last:  # automatic captions repeat the previous line in each cue
                lines.append(line)
                last = line
        if lines:
            cues.append((start, end, " ".join(lines)))
    return cues


def clock(seconds):
    m, s = divmod(int(seconds), 60)
    return f"{m // 60}:{m % 60:02}:{s:02}" if m >= 60 else f"{m}:{s:02}"


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("source", help="video link or file")
    ap.add_argument("out", type=Path, help="folder for the storyboard; it is kept out of git")
    ap.add_argument("--transcript", type=Path, help="SRT or VTT file")
    ap.add_argument("--lang", default="en", help="subtitle language to download (default: en)")
    ap.add_argument("--change", type=float, default=4, help="percent of the picture that must change to count as a new screen (default: 4)")
    a = ap.parse_args()

    link = re.match(r"https?://", a.source)
    for tool in ["ffmpeg", "ffprobe"] + ["yt-dlp"] * bool(link):
        if not shutil.which(tool):
            sys.exit(f"{tool} is not installed")
    for f in [a.transcript] + [Path(a.source)] * (not link):
        if f and not f.is_file():
            sys.exit(f"No such file: {f}")

    out = a.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / ".gitignore").write_text("*\n")
    video, subs = download(a.source, out, a.lang) if link else (Path(a.source).resolve(), None)
    subs = a.transcript or subs

    shots, count = find_shots(samples(video), a.change)
    if not shots:
        sys.exit(f"No picture in {video}")
    save_shots(video, out / "shots", [n for _, n in shots])

    if subs:
        speech = f"from {subs.name}"
    elif run("ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(video)).stdout.strip():
        speech = "none, but the video has sound: speech may be missing here"
    else:
        speech = "none, the video is silent"

    starts = [first / FPS for first, _ in shots]
    ends = starts[1:] + [count / FPS]
    said = [[] for _ in shots]
    for start, end, text in read_cues(subs) if subs else []:
        middle = (start + end) / 2
        said[max(0, sum(s <= middle for s in starts) - 1)].append(text)

    longest = max(range(len(shots)), key=lambda i: ends[i] - starts[i])
    facts = [f"Length: {clock(count / FPS)}", f"Shots: {len(shots)}",
             f"Longest on one shot: {ends[longest] - starts[longest]:.0f} s (shot {longest + 1})", f"Transcript: {speech}"]  # fmt: skip
    page = [f"# {video.name}", "\n".join(f"- {f}" for f in facts)]
    for i, words in enumerate(said):
        page += [f"## Shot {i + 1}, {clock(starts[i])} to {clock(ends[i])}", f"![](shots/shot-{i + 1:03}.jpg)"]
        page += ["> " + " ".join(words)] if words else []
    board = out / "storyboard.md"
    board.write_text("\n\n".join(page) + "\n", encoding="utf-8")
    print("\n".join([str(board), *facts]))


if __name__ == "__main__":
    main()
