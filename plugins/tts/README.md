# tts

Reads Claude's finished replies aloud on macOS and Linux, in a natural voice that runs on your computer ([Kokoro](https://huggingface.co/hexgrad/Kokoro-82M)). No text or audio leaves your machine.

## Install

```Shell
claude plugin marketplace add yunusgulcu/claude-plugins
claude plugin install tts@yunusgulcu
```

Claude Code doesn't update plugins from this marketplace unless you ask it to. Turn on auto-update in `/plugin`, under **Marketplaces**, `yunusgulcu`, or update by hand with `claude plugin update tts@yunusgulcu`.

On first use the plugin sets itself up in the background (about 600 MB, a few minutes). Replies stay silent until that's done; `/tts` tells you if it's still setting up. Needs `jq`: built into macOS 15+; on Linux, install it with your package manager, along with PortAudio (`portaudio` on Fedora, `libportaudio2` on Debian and Ubuntu). Tested with Claude Code 2.1.346 on Apple Silicon, and on x86_64 Linux (Bazzite, Fedora 45, PipeWire).

## Use

| Command          | What it does                                                        |
| ---------------- | ------------------------------------------------------------------- |
| `/tts`           | Stops what's being read and shows the level.                        |
| `/tts all`       | Reads every reply, and what Claude chooses to say aloud (default).  |
| `/tts important` | Reads only what Claude chooses to say aloud.                        |
| `/tts off`       | Reads nothing.                                                      |
| `/tts volume 30` | Volume in percent, 1 to 100 (default 50).                           |
| `/tts speed 1.2` | Speaking speed, 0.5 to 2 (default 1.1).                             |
| `/tts again`     | Re-reads the last reply, at any level.                              |

`/tts` runs at once, even while Claude is working, and then its answer pops up in the corner. Only you see what it prints; Claude sees just the `/tts` line you typed.

Only replies to messages you typed are read. Replies to background tasks stay silent, and code blocks are skipped. Links, long paths, commit hashes, keys and long numbers aren't spelled out: you hear the link's label or site, the file's name, or "a hash", "an ID", "a number". Settings apply to every session.

Claude chooses to say something aloud only when finding out later would cost you something: a change in production waits for your validation, a destructive action waits for your approval, or something time-sensitive needs you now. Finished tasks, summaries and ordinary questions stay in the written reply. Ask it to read something to you ("read me the plan") and it says that aloud too. The message also shows on screen, in case you miss it. Only the main session does this, never its subagents. At `all`, a reply that ends while such a message is still playing isn't read, so it doesn't cut the message off; `/tts again` reads it.

**Turkish:** ask Claude to read something out in Turkish ("bunu Türkçe oku", "read me the summary in Turkish") and it uses a Turkish voice, [Supertonic 3](https://huggingface.co/Supertone/supertonic-3), also on your computer. The first time you ask, it downloads the voice (about 400 MB) and asks you to try again when it's ready. Its slowest speed is 0.7. Finished replies are always read with the English voice, Turkish ones too.

## What it stores

Everything lives in the plugin's data folder, `~/.claude/plugins/data/tts-yunusgulcu`:

- its own uv, Python, packages and the voice model, each pinned and checksum-verified (`scripts/install.sh`, `scripts/requirements.txt`)
- the text of each session's last reply, for `/tts again`, deleted after 7 days
- the text of the last message Claude spoke on its own, until the next one replaces it

Something off? `/tts debug` records why each reply was or wasn't read, plus the text and audio of spoken replies, for 2 days. Setup failures show up as a notice in Claude Code.

## Uninstall

```Shell
claude plugin uninstall tts@yunusgulcu
```

Claude Code deletes the data folder with the plugin, so nothing is left behind.

Versions before 0.2.0 kept everything in `~/.local/share/claude-tts`. Updating moves it into the data folder and leaves a link in its place for two weeks, for sessions still running the old version. If you uninstall a version before 0.2.0, or within two weeks of updating from one, also run `rm -rf ~/.local/share/claude-tts`.

## License

The Turkish voice model is under its own license, [OpenRAIL-M](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE), which rules out some uses. The plugin:

GPL-3.0-only, see [LICENSE](../../LICENSE).
