#!/bin/bash
# Copyright (C) 2026 Yunus Gülcü
# SPDX-License-Identifier: GPL-3.0-only
# Stop hook: reads Claude's finished reply aloud. `tts.sh command <data-folder> <session-id> [arg]` is the /tts command,
# run by hooks/register.ts the moment it is typed, with no turn of Claude's;
# `tts.sh say` is the PostToolUse hook that speaks the tts:say skill's message, at levels all and important,
# and shows it to the user too, in case they missed the audio.
# Problems go to the user ($home/notices, shown as the hook's systemMessage or by /tts), never to
# Claude: a Stop hook that reports an error to the model makes it keep working.
# Debugging is off by default. `/tts debug` turns it on: $home/log then gets one line per decision
# and $home/audio keeps each spoken reply's text and audio for 2 days. Failures are always logged.
[[ $OSTYPE == darwin* || $OSTYPE == linux* ]] || { [ "$1" = command ] && echo "Speech needs macOS or Linux"; exit 0; }
# A skill's command gets the data folder inline, not in its environment. A /tts typed in a session
# started before 0.2.0 sends the session id there instead; a data folder starts with /.
[ "$1" = command ] && [[ -z $2 || $2 == /* ]] && { CLAUDE_PLUGIN_DATA=$2; set -- command "${@:3}"; }
here=$(cd "$(dirname "$0")" && pwd)
old=$HOME/.local/share/claude-tts # where 0.1.x kept everything
home=${CLAUDE_TTS_HOME:-${CLAUDE_PLUGIN_DATA:-$old}} # everything this plugin stores; Claude Code deletes its data folder on uninstall
levelfile=$home/level volfile=$home/volume speedfile=$home/speed debug=$home/debug
last=$home/last # per session: <id>.txt = last reply
marker=claude-tts-player # in every player's arguments and nowhere in $home's path, so pkill -f finds just them
umask 077 # reply text stays owner-only, like Claude Code's own transcripts
# Move 0.1.x's folder into the data folder, so uninstalling leaves nothing behind. The link left in its place
# serves sessions still running 0.1.x, which would otherwise download the voice into $old again.
if [ -n "$CLAUDE_PLUGIN_DATA" ] && [ "$home" = "$CLAUDE_PLUGIN_DATA" ] && [ -d "$old" ] && [ ! -L "$old" ]; then
  rmdir "$home" 2>/dev/null # Claude Code makes it empty; anything in it means setup already ran here, and $old stays
  [ -e "$home" ] || { mv "$old" "$home" && ln -s "$home" "$old" &&
    rm -f "$home/installed" && # the venv holds absolute paths: set it up again, the model is kept
    echo "$(date '+%F %T') moved $old to $home, linked for 0.1.x sessions" >>"$home/log"; }
fi
[ -d "$last" ] || mkdir -p "$last"
chmod 700 "$home" # every run, not only at setup: a folder made by 0.1.0 is readable to other users, and setup is skipped while speech is off
# Never run from the user's project: sounddevice loads a libportaudio.dylib found in the working
# directory, and uv reads its config there. Every path below is absolute.
cd "$home" || exit 0
[ -f off ] && echo off >"$levelfile" && rm off # 0.1.1 and earlier: a file named off meant speech off

log_always() { echo "$(date '+%F %T') ${sid:0:8} $*" >>"$home/log"; }
log() { [ -f "$debug" ] || return 0; log_always "$@"; }
silent() { log "silent: $*"; exit 0; }
volume() { cat "$volfile" 2>/dev/null || echo 50; }
level() { cat "$levelfile" 2>/dev/null || echo all; } # all: every reply; important: only tts:say; off: nothing

notices() { # prints pending notices once, then clears them
  [ -s "$home/notices" ] || return
  mv "$home/notices" "$home/notices.shown" && cat "$home/notices.shown"
}

stop_playing() { pkill -f "$marker" && log "$1: stopped the player"; }

ready() { # false until the setup matches this version of the plugin; starts it (the lock: one at a time)
  [ "$(cat "$home/installed" 2>/dev/null)" = "$(cat "$here/install.sh" "$here/requirements.txt" | cksum)" ] && return
  set_up
}

turkish_ready() { # the Turkish model is downloaded the first time it's asked for
  [ -f "$home/models/supertonic-3/voice_styles/F1.json" ] && return
  mkdir -p "$home/models/supertonic-3" # tells install.sh to fetch it
  set_up
}

set_up() { # starts install.sh in the background; always false: the voice isn't there yet
  [ -n "$(find "$home/install-failed" -mmin -10 2>/dev/null)" ] && return 1 # failed moments ago: don't hammer
  local lock=(lockf -s -t 0) # macOS; Linux has flock instead
  command -v lockf >/dev/null || lock=(flock -n)
  CLAUDE_TTS_HOME=$home nohup "${lock[@]}" "$home/install.lock" bash "$here/install.sh" >/dev/null 2>&1 &
  return 1
}

speak() { # reason, text file[, player name]; $turkish set: with the Turkish voice
  local keep vol speed
  vol=$(volume) speed=$(cat "$speedfile" 2>/dev/null || echo 1.1)
  stop_playing "new reading" # a new reply cuts off the previous one
  if [ -f "$debug" ]; then
    mkdir -p "$home/audio"; keep=$home/audio/$(date +%Y%m%d-%H%M%S)-${sid:0:8}.flac
    cp "$2" "${keep%.flac}.txt"
  fi
  log "speak ($1): $(wc -c <"$2" | tr -d ' ') chars, volume $vol%, speed $speed${keep:+, kept as ${keep##*/}}"
  { TTS_HOME=$home TTS_SID=${sid:0:8} TTS_KEEP=$keep TTS_VOLUME=$vol TTS_SPEED=$speed TTS_TURKISH=$turkish \
    "$home/venv/bin/python" -I "$here/tts.py" "${3:-$marker}" <"$2" 2>"$home/player.err" || {
    # the exception's type only: its message can quote the reply
    log_always "player failed (exit $?): $(grep -v '^ ' "$home/player.err" | tail -n 1 | cut -d: -f1)"
    echo "A reading failed. Details: $home/log" >>"$home/notices"
  }; } >/dev/null 2>&1 &
}

if [ "$1" = command ]; then
  sid=$2 arg=$3
  setting_up="The voice is still being set up (one-time download, a few minutes)."
  [ -f "$home/install-failed" ] && setting_up="Voice setup failed and will be retried on a later reply. Details: $home/log"
  status() {
    case $(level) in
      all) echo "Speech: every reply, at $(volume)% volume" ;;
      important) echo "Speech: only what Claude chooses to say aloud, at $(volume)% volume" ;;
      *) echo "Speech off"; return ;;
    esac
    ready || echo "$setting_up"
  }
  case $arg in
    again)
      if ! ready; then echo "$setting_up"
      elif [ -s "$last/$sid.txt" ]; then speak "/tts again" "$last/$sid.txt"; echo "Reading the last reply again"
      else echo "No reply to read yet"; fi ;;
    debug)
      if [ -f "$debug" ]; then rm "$debug"; echo "Debugging off"
      else touch "$debug"; echo "Debugging on: $home/log and $home/audio now record what is read, for 2 days"; fi ;;
    speed)
      if [[ "$4" =~ ^[0-9]+(\.[0-9]+)?$ ]] && awk -v s="$4" 'BEGIN { exit !(s >= 0.5 && s <= 2) }'; then
        echo "$4" >"$speedfile"; log "/tts speed $4"; echo "Speed set to $4x"
      else echo "Use /tts speed with a number from 0.5 to 2, for example /tts speed 1.2"; fi ;;
    volume)
      if [[ "$4" =~ ^[0-9]+$ ]] && [ "$4" -ge 1 ] && [ "$4" -le 100 ]; then
        echo "$4" >"$volfile"; log "/tts volume $4"; echo "Volume set to $4%"
      else echo "Use /tts volume with a number from 1 to 100, for example /tts volume 30"; fi ;;
    all|important|off)
      echo "$arg" >"$levelfile"; log "/tts $arg"
      [ "$arg" = all ] || stop_playing "/tts $arg"
      status ;;
    "")
      stop_playing "/tts" && echo "Stopped reading"
      status; echo "Change it with /tts all, /tts important or /tts off" ;;
    *) echo "Use /tts all, /tts important, /tts off, /tts again, /tts volume 30 or /tts speed 1.2" ;;
  esac
  notices
  exit 0
fi

if [ "$1" = start ]; then # SessionStart: stdout becomes Claude's context. A skill description alone never got tts:say called, so the rules live here
  [ "$(level)" = off ] || echo "Speech is on. The tts:say skill speaks plain text aloud, reaching a user who may be away from the screen. When the user asks you to read or say something to them (\"read me\", \"read it out\", \"say it\"), pass that text to tts:say. Start it with \"tr:\" if the text is Turkish, or it is read with English pronunciation; to read something in Turkish that isn't, translate it first. Unasked, tts:say is a pager: page the user, in one or two sentences, when finding out at their next look at the screen would be too late. That means a change in production waiting for their validation, a destructive or irreversible action waiting for their approval, or something time-sensitive, such as an outage or a deadline about to pass. Everything else goes in your written reply, including questions, finished tasks and summaries."
  exit 0
fi

if [ "$1" = say ]; then # runs after every Skill call; the message arrives as JSON, never on a shell line
  command -v jq >/dev/null || exit 0
  { IFS= read -r sid; IFS= read -r agent; msg=$(cat); } < <(jq -r 'select(.tool_input.skill == "tts:say" or .tool_response.commandName == "tts:say") | .session_id // "none", .agent_id // "", .tool_input.args // ""')
  [ -n "$sid" ] || exit 0
  not_spoken() { log "tts:say not spoken: $1"; jq -n --arg m "Not spoken: $1" '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: $m}}'; exit 0; }
  [ -z "$agent" ] || not_spoken "only the main session speaks to the user. Put the message in your result instead."
  [ "$(level)" != off ] || not_spoken "the user has turned speech off."
  [ -n "$msg" ] || not_spoken "pass the message as the skill's arguments."
  ready || not_spoken "the voice is still being set up."
  turkish=
  if [[ $msg == tr:* ]]; then
    turkish=1 msg=${msg#tr:}; msg=${msg# }
    turkish_ready || not_spoken "the Turkish voice is being downloaded (once, about 400 MB, a few minutes). Tell the user to ask again when it's ready."
  fi
  printf '%s' "$msg" >"$home/said.txt"
  speak tts:say "$home/said.txt" "$marker-say"
  jq -n --arg m "Said aloud: $msg" '{systemMessage: $m}'
  exit 0
fi

if ! command -v jq >/dev/null; then
  [ "$(level)" = off ] || echo '{"systemMessage": "tts: jq is needed to read replies aloud (install it with brew or your package manager). /tts off silences this."}'
  exit 0
fi
trap 'n=$(notices) && jq -n --arg m "tts: $n" "{systemMessage: \$m}"' EXIT # the hook's only stdout
# Code blocks and markdown symbols are dropped: nobody wants them read out.
{ IFS= read -r sid; IFS= read -r transcript; t=$(sed '/^[[:space:]]*```/,/^[[:space:]]*```/d' | tr -d '*#`|'); } \
  < <(jq -r '.session_id // "none", .transcript_path // "", .last_assistant_message // ""')

text=$last/$sid.txt
[ -n "$t" ] || silent "reply has no text to read"
printf '%s' "$t" >"$text" # saved even when not spoken, for /tts again
{ # housekeeping, off the reply's path
  find "$last" -type f -mtime +7 -delete
  [ -d "$home/audio" ] && find "$home/audio" -type f -mtime +2 -delete
  [ -f "$home/log" ] && [ "$(wc -l <"$home/log")" -gt 20000 ] && tail -n 10000 "$home/log" >"$home/log.tmp" && mv "$home/log.tmp" "$home/log"
  # Claude Code deletes a replaced version's files 14 days after the update, so by then no session runs 0.1.x.
  # shortcut: an uninstall within those 14 days leaves the dead link. A 0.1.x session may have rebuilt the
  # venv through the link, so check it still runs without one.
  [ -n "$(find "$old" -prune -type l -mtime +14)" ] && rm "$old" && { [ -x "$home/venv/bin/python" ] || rm -f "$home/installed"; }
} >/dev/null 2>&1 &
[ "$(level)" = all ] || silent "level is $(level)"
pgrep -f "$marker-say" >/dev/null && silent "a tts:say message is playing" # the reply would cut it off; /tts again reads it

# Speak only turns the user started or typed into; stay quiet for replies to background-task
# notifications and other sessions, which would otherwise cut off a reply being read.
# The transcript tags each turn's opener (.origin) and each mid-turn message (.attachment.origin);
# read backwards, the first of either that settles it ends the scan. No answer fails open: speak.
if [ -f "$transcript" ]; then
  human=$({ command -v tac >/dev/null && tac "$transcript" || tail -r "$transcript"; } | # tac: Linux; tail -r: macOS
    jq -n 'first(inputs | if .type == "user" and .origin then .origin.kind == "human" elif .attachment.origin.kind == "human" then true else empty end)')
  [ "$human" = false ] && silent "turn not started by the user"
fi

ready || silent "voice not set up yet"
speak reply "$text"
