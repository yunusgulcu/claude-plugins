# Copyright (C) 2026 Yunus Gülcü
# SPDX-License-Identifier: GPL-3.0-only
# Speaks stdin with Kokoro as one continuous audio stream, rendering ahead of playback.
# Run by tts.sh, which passes the settings as TTS_* variables; argv[1] is only its pkill -f marker.
# `python3 tts.py check` tests speakable() and needs none of the setup.
import os, queue, re, signal, sys, threading, time

A = r"A-Za-z0-9"
UNSPEAKABLE = (  # in this order: each rule sees what the ones before it left
    (r"\[([^\]]+)\]\((?:[^\s()]|\([^\s()]*\))+\)", r"\1"),  # [label](address): the label
    (r"https?://(?:www\.)?([\w.-]*\w)[^\s)>\]]*(?<![.,;:!?])", r"\1"),  # address: its host
    (r"(?<![\w/.~-])~?/(?:[\w.@+-]+/){2,}(?=[\w.@+-])", ""),  # long absolute path: its last part
    (r"\b[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\b", "an ID"),
    (r"\b(?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}\b", "a hash"),  # commit hash: hex with a digit and a letter
    # shortcut: any 16+ letters-and-digits run counts as a key or token, so a long camelCase name
    # with a digit in it is lost too; narrow this if real words go missing.
    (rf"(?<![{A}])(?=[A-Za-z]*\d)(?=\d*[A-Za-z])[{A}]{{16,}}(?![{A}])", "an ID"),
    (r"(?<![\w.])\d{9,}(?![\w]|[.,]\d)", "a number"),  # account, case or phone number
)


def speakable(text):  # links, paths, hashes, keys and long numbers: a short stand-in is spoken instead
    for pattern, spoken in UNSPEAKABLE:
        text = re.sub(pattern, spoken, text)
    return text


if sys.argv[1:] == ["check"]:
    for raw, want in (
        ("See [the docs](https://example.com/a/b_(c)) now", "See the docs now"),
        ("Public at https://www.example.com/acme/widgets, version 0.1.0.", "Public at example.com, version 0.1.0."),
        ("(https://example.com/x)Next", "(example.com)Next"),
        ("Saved to /var/folders/zz/abc123_x9y8z7w6v5u4t3s2r1q0/T/notes-2026-01-02.md", "Saved to notes-2026-01-02.md"),
        ("Committed in 1a2b3c4. Then 0f9e8d7 and deadbee5: done", "Committed in a hash. Then a hash and a hash: done"),
        ("request 123e4567-e89b-12d3-a456-426614174000 failed", "request an ID failed"),
        ("key tok_Zx81kQp02LmN7rTt9VbY and AKIAIOSFODNN7EXAMPLE", "key tok_an ID and an ID"),
        ("Account 123456789012 is closed.", "Account a number is closed."),
        # left alone
        ("v2.1.337 on 2026-12-08 at 12:07Z, 1500000 rows, 3.141592653589", None),
        ("python3 web3tools ABC-WEB-9 claude-501 pin-project-lite acme/widget-store", None),
        ("Type /tts again, the /shop/cart route, ~/Repos/acme, read/write/execute, plugins/tts/scripts/tts.py, decade, feedback", None),
        ("meeting-notes-for-the-board-2026-01-02 last_assistant_message", None),
    ):
        assert speakable(raw) == (want or raw), (raw, speakable(raw))
    print("ok")
    sys.exit()

# SIGTERM (tts.sh's pkill) is taken by a waiting thread, not a handler: a handler would wait for the
# main thread to come back from a render (seconds). Blocked before the imports below, because
# sounddevice starts audio threads on import and every thread must inherit the mask.
signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGTERM})

import numpy as np
import sounddevice as sd
import soundfile as sf
from kokoro_onnx import SAMPLE_RATE, Kokoro

home, sid = os.environ["TTS_HOME"], os.environ["TTS_SID"]
volume, speed = float(os.environ["TTS_VOLUME"]) / 100, float(os.environ["TTS_SPEED"])
keep = os.environ.get("TTS_KEEP")  # where to keep the audio (flac), set while debugging
debug = os.path.exists(f"{home}/debug")
t0 = time.time()
played = 0.0  # seconds handed to the audio device


def log(msg):
    if debug:
        with open(f"{home}/log", "a") as f:
            f.write(f"{time.strftime('%F %T')} {sid} player pid {os.getpid()}: {msg}\n")


def stopped():  # tts.sh's pkill: a newer reading or /tts off
    signal.sigwait({signal.SIGTERM})
    log(f"stopped by signal after ~{played:.0f}s played, {rendered}/{total} sentences rendered")
    if kept:
        kept.close()
    os._exit(0)  # not sys.exit: the player thread would keep playing what's queued


# A dot inside a file name or address (tts.py, .env, example.com) is spoken as "dot": Kokoro would
# pause on it like a sentence end. Left alone: decimals (1.5) and letter abbreviations (e.g.).
text = re.sub(r"(?<=\w\w)\.(?=[A-Za-z])|(?<=\w)\.(?=[A-Za-z]{2})|(?<![\w.])\.(?=[A-Za-z])", " dot ", speakable(sys.stdin.read()))
# Rendered a paragraph at a time, not a sentence at a time: with the sentences around it in view,
# Kokoro varies its melody; alone, every sentence gets the same rise and fall. A paragraph is cut at
# sentence ends only when it is too long to render in time (see budget below).
paragraphs = [[s for s in re.split(r"(?<=[.!?])\s+", p) if re.search(r"\w", s)] for p in text.split("\n")]
paragraphs = [p for p in paragraphs if p]
if not paragraphs:
    sys.exit()
total = sum(len(p) for p in paragraphs)
rendered = 0  # sentences
kept = sf.SoundFile(keep, "w", samplerate=SAMPLE_RATE, channels=1, format="FLAC") if keep else None
threading.Thread(target=stopped, daemon=True).start()
kokoro = Kokoro(f"{home}/models/kokoro-v1.0.onnx", f"{home}/models/voices-v1.0.bin")
chunks = queue.Queue()


def play():
    global played
    with sd.OutputStream(samplerate=SAMPLE_RATE, channels=1, dtype="float32") as out:
        log(f"output device: {sd.query_devices(out.device)['name']}, latency {out.latency:.2f}s")
        while (audio := chunks.get()) is not None:
            out.write(audio)
            played += len(audio) / SAMPLE_RATE
        # The device plays what we write up to out.latency later (1.25 s on Bluetooth earbuds), and
        # closing the stream drops whatever hasn't come out yet, which clipped the last half second.
        # Trailing silence as long as that delay pushes the real ending out first.
        out.write(np.zeros(int(SAMPLE_RATE * (out.latency + 0.25)), dtype="float32"))
        out.stop()


player = threading.Thread(target=play)
player.start()
audio_end = None  # wall-clock time at which everything queued so far will have been played
longest_gap = 0.0
rate = 50.0  # characters rendered per second: a first guess, then measured on each chunk
try:
    for sentences in paragraphs:
        while sentences:
            # Budget in characters for this chunk: it may take as long to render as there is audio
            # still queued, plus 2 s of silence we accept. The first chunk is capped at ~5 s of waiting.
            ahead = max(0.0, audio_end - time.time()) if audio_end else 3.0
            budget = min(450, rate * (ahead + 2))
            chunk = [sentences.pop(0)]
            while sentences and len(" ".join(chunk + sentences[:1])) <= budget:
                chunk.append(sentences.pop(0))
            started = time.time()
            audio, _ = kokoro.create(" ".join(chunk), voice="af_heart", lang="en-us", speed=speed)
            now = time.time()
            rate = len(" ".join(chunk)) / (now - started)
            if kept:
                kept.write(audio)
            if audio_end is None:
                log(f"first words ready after {now - t0:.1f}s, {total} sentences")
            else:
                longest_gap = max(longest_gap, now - audio_end)
            audio_end = max(audio_end or now, now) + len(audio) / SAMPLE_RATE
            chunks.put(audio * volume)
            rendered += len(chunk)
except Exception as e:
    log(f"render error after sentence {rendered}/{total}: {type(e).__name__}")  # no reply text in the log
    raise
finally:
    chunks.put(None)  # on a render error too, or the player thread waits forever and the process hangs
    if kept:
        kept.close()
del kokoro  # free the model while the queued audio plays out
player.join()
log(f"finished: {played:.0f}s played, {rendered}/{total} sentences, longest silence waiting for a render {longest_gap:.1f}s")
