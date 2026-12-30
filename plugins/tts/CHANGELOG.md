# Changelog

## 0.4.0 - 2026-12-30

Claude can read something out in Turkish: ask it to ("bunu Türkçe oku", "read me the summary in Turkish"). It uses a Turkish voice ([Supertonic 3](https://huggingface.co/Supertone/supertonic-3)), which also runs on your computer and is downloaded the first time you ask (about 400 MB). Finished replies are still read with the English voice, whatever language they're in. Updating sets the voice up again once (packages only, the model is kept).

## 0.3.1 - 2026-12-24

Claude speaks up on its own only for something really important: a change in production waiting for your validation, a destructive action waiting for your approval, or something time-sensitive. It no longer does so to sum up a turn, report a finished task or ask an ordinary question. Asking it to read something to you works as before.

## 0.3.0 - 2026-12-14

Runs on Linux too. Setup downloads the Linux build of uv, and the parts that used macOS-only commands (`lockf`, `pgrep -q`, `tail -r`) now use what Linux has. Linux needs `jq` and PortAudio from your package manager. Tested on x86_64; ARM Linux gets the matching uv build but is untested. Updating sets the voice up again once on macOS too (packages only, the model is kept).

## 0.2.1 - 2026-12-13

Ask Claude to read something to you ("read me the plan", "read it out") and it says it aloud, at levels `all` and `important`, however long it is.

`/tts` now runs the moment you type it, even while Claude is working, and no longer goes through Claude: only you see its answer, and Claude sees just the `/tts` line you typed, on its next turn. Typed while Claude is working, its answer pops up in the corner too, since the transcript adds it only when the turn ends. A bare `/tts` stops a reading at once, mid-turn too. The confirmation ("Volume set to 30%") is no longer read aloud. Needs a Claude Code that loads plugin hooks modules (tested with 2.1.346).

## 0.2.0 - 2026-12-08

Claude can say something aloud on its own when you need to hear it now: it's blocked on your decision, a long task finished or failed, or something broke. The message also shows on screen, in case you miss it. While speech is on, each session starts with a short note telling Claude when to do this. Speech now has three levels: `/tts all` reads every reply (the default), `/tts important` reads only what Claude chooses to say aloud, `/tts off` reads nothing. A bare `/tts` no longer toggles: it stops what's being read and shows the level. If you had speech off, it stays off. Volume is now `/tts volume 30` instead of `/tts 30`, and no longer turns speech on.

Links, long paths, commit hashes, keys and long numbers are no longer spelled out. You hear a link's label or site, a file's name, or "a hash", "an ID", "a number" instead.

Uninstalling now leaves nothing behind: everything the plugin stores moved from `~/.local/share/claude-tts` into its data folder, which Claude Code deletes with the plugin. Updating moves it over and sets the voice up again once (packages only, the model is kept).

Licensed under GPL-3.0-only.

## 0.1.1 - 2026-12-07

Security: the player no longer runs from your project folder, where a planted `libportaudio.dylib` would have been loaded and run on every spoken reply; setup also ignores uv config files. uv is raised from 0.9.18 to 0.13.13, which clears three published advisories. Stored reply text is readable only by you. Updating sets the voice up again once (packages only, the model is kept).

## 0.1.0 - 2026-12-07

First release: replies read aloud with the Kokoro voice, `/tts` for on/off, volume, speed and `again`.
