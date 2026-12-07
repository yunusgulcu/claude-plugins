# tts

Reads Claude's finished replies aloud on macOS, in a natural voice that runs on your Mac ([Kokoro](https://huggingface.co/hexgrad/Kokoro-82M)). No text or audio leaves your machine.

## Install

```Shell
claude plugin marketplace add yunusgulcu/claude-plugins
claude plugin install tts@yunusgulcu
```

On first use the plugin sets itself up in the background (about 600 MB, a few minutes). Replies stay silent until that's done; `/tts` tells you if it's still setting up. Needs macOS with `jq` (built into macOS 15+). Tested on Apple Silicon with Claude Code 2.1.337.

## Use

| Command          | What it does                                       |
| ---------------- | -------------------------------------------------- |
| `/tts`           | Speech on or off. Off stops a reply mid-sentence.  |
| `/tts 30`        | Volume in percent (default 50).                    |
| `/tts speed 1.2` | Speaking speed, 0.5 to 2 (default 1.1).            |
| `/tts again`     | Re-reads the last reply, even while speech is off. |

Only replies to messages you typed are read. Replies to background tasks stay silent, and code blocks are skipped. Settings apply to every session.

## What it stores

Everything lives in `~/.local/share/claude-tts`:

- its own uv, Python, packages and the voice model, each pinned and checksum-verified (`scripts/install.sh`, `scripts/requirements.txt`)
- the text of each session's last reply, for `/tts again`, deleted after 7 days

Something off? `/tts debug` records why each reply was or wasn't read, plus the text and audio of spoken replies, for 2 days. Setup failures show up as a notice in Claude Code.

## Uninstall

```Shell
claude plugin uninstall tts@yunusgulcu
rm -rf ~/.local/share/claude-tts
```
