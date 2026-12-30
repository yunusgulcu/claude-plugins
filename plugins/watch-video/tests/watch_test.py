# Copyright (C) 2026 Yunus Gülcü
# SPDX-License-Identifier: GPL-3.0-only
# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.2"]
# ///
"""Self-check, needs ffmpeg: uv run --script plugins/watch-video/tests/watch_test.py"""
import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPT = Path(__file__).parents[1] / "skills/watch-video/watch.py"
sys.path.insert(0, str(SCRIPT.parent))
import watch


def clip(path, *boxes, seconds, codec=()):
    """A grey app window with a dark header; each box is x:y:w:h:color:from:to."""
    draw = ["drawbox=0:0:640:40:0x333333:fill"]
    for b in boxes:
        x, y, w, h, color, start, end = b.split(":")
        draw.append(f"drawbox={x}:{y}:{w}:{h}:{color}:fill:enable='gte(t,{start})*lt(t,{end})'")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=0xeeeeee:s=640x360:r=30:d={seconds}",
                    "-vf", ",".join(draw), *codec, "-pix_fmt", "yuv420p", str(path)], check=True)  # fmt: skip


def shots(path, change=4):
    return watch.find_shots(watch.samples(path), change)[0]


with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp) / "Işık ğ"
    tmp.mkdir()

    # Same header throughout; a panel, then a small dialog for 1 s. A blinking caret is not a screen.
    clip(tmp / "app.mp4", "40:80:300:200:0x4477cc:3:9", "400:120:90:60:white:6:7", "20:60:2:14:black:1:2", seconds=12)
    for change, expected in ((4, [0, 3, 9]), (2, [0, 3, 6, 7, 9])):  # the dialog covers 2.3 percent
        found = [round(s / watch.FPS) for s, _ in shots(tmp / "app.mp4", change)]
        assert found == expected, (change, found)

    # A menu of thin text on white is a screen although few pixels change.
    lines = [f"420:{60 + 14 * i}:110:1:black:3:6" for i in range(18)]
    clip(tmp / "menu.mp4", *lines, seconds=9)
    assert len(shots(tmp / "menu.mp4")) == 3

    # A frame held for seconds (variable frame rate) is saved as itself, not as the frame after it.
    clip(tmp / "vfr.mp4", "0:40:640:320:red:2:6", "0:40:640:320:blue:6:10", seconds=10)
    subprocess.run(["ffmpeg", "-v", "error", "-i", str(tmp / "vfr.mp4"), "-vf", "mpdecimate", "-fps_mode", "vfr", str(tmp / "held.mp4")], check=True)
    (tmp / "talk.vtt").write_text(
        "WEBVTT\n\n00:01.000 --> 00:01.500\n<v Ayşe>First &amp; grey</v>\n\n1\n00:00:03.000 --> 00:00:04.000\nred one\n\n"
        "00:04.000 --> 00:05.000\nred one\nred two\n\n00:07.000 --> 00:08.000\nblue\n", encoding="utf-8")  # fmt: skip
    out = tmp / "out"
    done = subprocess.run([sys.executable, str(SCRIPT), str(tmp / "held.mp4"), str(out), "--transcript", str(tmp / "talk.vtt")], capture_output=True, text=True, encoding="utf-8")
    assert done.returncode == 0, done.stderr
    board = (out / "storyboard.md").read_text(encoding="utf-8")
    assert [l[2:] for l in board.splitlines() if l.startswith("> ")] == ["First & grey", "red one red two", "blue"], board
    rgb = [subprocess.run(["ffmpeg", "-v", "error", "-i", str(f), "-vf", "crop=20:20:300:200,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout for f in sorted((out / "shots").iterdir())]
    assert len(rgb) == 3 and rgb[1][0] > 200 > rgb[1][2] and rgb[2][2] > 200 > rgb[2][0], rgb
    assert (out / ".gitignore").read_text() == "*\n"

    # Movement that never settles still gets a shot every 2 s, and more than 100 shots can be saved.
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=10:d=30", str(tmp / "busy.mp4")], check=True)
    busy = shots(tmp / "busy.mp4")
    assert 13 <= len(busy) <= 60, len(busy)
    watch.save_shots(tmp / "busy.mp4", out / "shots", list(range(110)))
print("ok")
