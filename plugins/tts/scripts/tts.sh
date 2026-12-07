#!/bin/bash
# Stop hook: reads Claude's finished reply aloud. `tts.sh command <session-id> [arg]` is the /tts command.
# Problems go to the user ($home/notices, shown as the hook's systemMessage or by /tts), never to
# Claude: a Stop hook that reports an error to the model makes it keep working.
# Debugging is off by default. `/tts debug` turns it on: $home/log then gets one line per decision
# and $home/audio keeps each spoken reply's text and audio for 2 days. Failures are always logged.
[[ $OSTYPE == darwin* ]] || { [ "$1" = command ] && echo "Speech needs macOS"; exit 0; }
here=$(cd "$(dirname "$0")" && pwd)
home=${CLAUDE_TTS_HOME:-$HOME/.local/share/claude-tts} # everything this plugin stores; delete it to uninstall
off=$home/off volfile=$home/volume speedfile=$home/speed debug=$home/debug
last=$home/last # per session: <id>.txt = last reply, <id>.cmd = the turn in progress is a /tts command
marker=claude-tts-player # in every player's arguments and nowhere in $home's path, so pkill -f finds just them
umask 077 # reply text stays owner-only, like Claude Code's own transcripts
[ -d "$last" ] || mkdir -p "$last"
chmod 700 "$home" # every run, not only at setup: a folder made by 0.1.0 is readable to other users, and setup is skipped while speech is off
# Never run from the user's project: sounddevice loads a libportaudio.dylib found in the working
# directory, and uv reads its config there. Every path below is absolute.
cd "$home" || exit 0

log_always() { echo "$(date '+%F %T') ${sid:0:8} $*" >>"$home/log"; }
log() { [ -f "$debug" ] || return 0; log_always "$@"; }
silent() { log "silent: $*"; exit 0; }
volume() { cat "$volfile" 2>/dev/null || echo 50; }

notices() { # prints pending notices once, then clears them
  [ -s "$home/notices" ] || return
  mv "$home/notices" "$home/notices.shown" && cat "$home/notices.shown"
}

stop_playing() { pkill -f "$marker" && log "$1: stopped the player"; }

ready() { # false until the setup matches this version of the plugin; starts it (lockf: one at a time)
  [ "$(cat "$home/installed" 2>/dev/null)" = "$(cat "$here/install.sh" "$here/requirements.txt" | cksum)" ] && return
  [ -n "$(find "$home/install-failed" -mmin -10 2>/dev/null)" ] && return 1 # failed moments ago: don't hammer
  CLAUDE_TTS_HOME=$home nohup lockf -s -t 0 "$home/install.lock" bash "$here/install.sh" >/dev/null 2>&1 &
  return 1
}

speak() { # reason, text file
  local keep vol speed
  vol=$(volume) speed=$(cat "$speedfile" 2>/dev/null || echo 1.1)
  stop_playing "new reading" # a new reply cuts off the previous one
  if [ -f "$debug" ]; then
    mkdir -p "$home/audio"; keep=$home/audio/$(date +%Y%m%d-%H%M%S)-${sid:0:8}.flac
    cp "$2" "${keep%.flac}.txt"
  fi
  log "speak ($1): $(wc -c <"$2" | tr -d ' ') chars, volume $vol%, speed $speed${keep:+, kept as ${keep##*/}}"
  { TTS_HOME=$home TTS_SID=${sid:0:8} TTS_KEEP=$keep TTS_VOLUME=$vol TTS_SPEED=$speed \
    "$home/venv/bin/python" -I "$here/tts.py" $marker <"$2" 2>"$home/player.err" || {
    # the exception's type only: its message can quote the reply
    log_always "player failed (exit $?): $(grep -v '^ ' "$home/player.err" | tail -n 1 | cut -d: -f1)"
    echo "A reading failed. Details: $home/log" >>"$home/notices"
  }; } >/dev/null 2>&1 &
}

if [ "$1" = command ]; then
  sid=$2 arg=$3
  echo "$arg" >"$last/$sid.cmd"
  setting_up="The voice is still being set up (one-time download, a few minutes)."
  [ -f "$home/install-failed" ] && setting_up="Voice setup failed and will be retried on a later reply. Details: $home/log"
  on() { rm -f "$off"; log "/tts${arg:+ $arg}: on"; echo "Speech on at $(volume)% volume"; ready || echo "$setting_up"; }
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
    "")
      if [ -f "$off" ]; then on; else touch "$off"; log "/tts: off"; stop_playing "/tts off"; echo "Speech off"; fi ;;
    *)
      if [[ "$arg" =~ ^[0-9]+$ ]] && [ "$arg" -ge 1 ] && [ "$arg" -le 100 ]; then echo "$arg" >"$volfile"; on
      else echo "Use /tts, /tts again, /tts speed 1.2, or /tts with a volume from 1 to 100"; fi ;;
  esac
  notices
  exit 0
fi

if ! command -v jq >/dev/null; then
  [ -f "$off" ] || echo '{"systemMessage": "tts: jq is needed to read replies aloud (brew install jq). /tts turns speech off."}'
  exit 0
fi
trap 'n=$(notices) && jq -n --arg m "tts: $n" "{systemMessage: \$m}"' EXIT # the hook's only stdout
# Code blocks and markdown symbols are dropped: nobody wants them read out.
{ IFS= read -r sid; IFS= read -r transcript; t=$(sed '/^[[:space:]]*```/,/^[[:space:]]*```/d' | tr -d '*#`|'); } \
  < <(jq -r '.session_id // "none", .transcript_path // "", .last_assistant_message // ""')

# The reply to a /tts command is never saved as "the last reply", and after `again` it isn't spoken
# either (it would cut the replay off). A marker older than 5 minutes is from a turn that never finished.
text=$last/$sid.txt
fresh=$(find "$last/$sid.cmd" -mmin -5 2>/dev/null) cmd=$(cat "$last/$sid.cmd" 2>/dev/null)
rm -f "$last/$sid.cmd"
if [ -n "$fresh" ]; then
  [ "$cmd" = again ] && silent "reply to /tts again"
  text=$home/confirmation.txt
fi
[ -n "$t" ] || silent "reply has no text to read"
printf '%s' "$t" >"$text" # saved even when not spoken, for /tts again
{ # housekeeping, off the reply's path
  find "$last" -type f -mtime +7 -delete
  [ -d "$home/audio" ] && find "$home/audio" -type f -mtime +2 -delete
  [ -f "$home/log" ] && [ "$(wc -l <"$home/log")" -gt 20000 ] && tail -n 10000 "$home/log" >"$home/log.tmp" && mv "$home/log.tmp" "$home/log"
} >/dev/null 2>&1 &
[ -f "$off" ] && silent "speech is off"

# Speak only turns the user started or typed into; stay quiet for replies to background-task
# notifications and other sessions, which would otherwise cut off a reply being read.
# The transcript tags each turn's opener (.origin) and each mid-turn message (.attachment.origin);
# read backwards, the first of either that settles it ends the scan. No answer fails open: speak.
if [ -f "$transcript" ]; then
  human=$(tail -r "$transcript" |
    jq -n 'first(inputs | if .type == "user" and .origin then .origin.kind == "human" elif .attachment.origin.kind == "human" then true else empty end)')
  [ "$human" = false ] && silent "turn not started by the user"
fi

ready || silent "voice not set up yet"
speak reply "$text"
