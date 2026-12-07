# Speaks stdin with Kokoro as one continuous audio stream, rendering ahead of playback.
# Run by tts.sh, which passes the settings as TTS_* variables; argv[1] is only its pkill -f marker.
import os, queue, re, signal, sys, threading, time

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
text = re.sub(r"(?<=\w\w)\.(?=[A-Za-z])|(?<=\w)\.(?=[A-Za-z]{2})|(?<![\w.])\.(?=[A-Za-z])", " dot ", sys.stdin.read())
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
