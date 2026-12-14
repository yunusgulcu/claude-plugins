#!/bin/bash
# One-time setup, started in the background by tts.sh: downloads uv, Python, the packages and the
# voice model (~600 MB) into $CLAUDE_TTS_HOME, each pinned and checksum-verified. Safe to re-run;
# tts.sh starts it under lockf (flock on Linux), so only one runs at a time.
here=$(cd "$(dirname "$0")" && pwd)
home=${CLAUDE_TTS_HOME:-$HOME/.local/share/claude-tts}

uv_version=0.13.13
case $(uname -s)-$(uname -m) in
  Darwin-arm64) uv_target=aarch64-apple-darwin uv_sha=9e859ab62a9ad9a37ad8f33bb6982fd1529f1d6cd166355b77eb30fec703a5e5 ;;
  Darwin-*) uv_target=x86_64-apple-darwin uv_sha=3d03adbdd9f943190a6cc21042396d084f5389a2f2fdeea947616ed8f39d90f5 ;;
  Linux-aarch64) uv_target=aarch64-unknown-linux-gnu uv_sha=0fde2c32458c8679c6abfd391a99a3c313527d777859ac2331aa9882bff0aa9e ;;
  *) uv_target=x86_64-unknown-linux-gnu uv_sha=f5721ccf97321af0b405ca7d615a830a332848e3dfb293bcd93e95c829ab37a9 ;;
esac
uv_url=https://github.com/astral-sh/uv/releases/download/$uv_version/uv-$uv_target.tar.gz
python_version=3.12.12
models_url=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
model_sha=7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5
voices_sha=bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d

mkdir -p "$home/models" "$home/bin" && chmod 700 "$home" # owner-only: last/ holds reply text; 0.1.0 left it readable to other users
log() { echo "$(date '+%F %T') install  $*" >>"$home/log"; }
notice() { echo "$*" >>"$home/notices"; } # tts.sh shows these in Claude Code at the next reply or /tts
fail() { # tts.sh waits 10 minutes after a failure before starting us again
  log "failed: $*"; notice "Voice setup failed: $*. It will be retried on a later reply. Details: $home/log"
  touch "$home/install-failed"; exit 1
}

# What this setup was built from. tts.sh compares it with `installed`, so a plugin update that
# changes a pin sets the voice up again.
stamp=$(cat "$here/install.sh" "$here/requirements.txt" | cksum)
[ -f "$home/install-failed" ] || notice "Setting up the voice (one-time download, about 600 MB). Replies stay silent until it's done."

sha() { { sha256sum "$1" || shasum -a 256 "$1"; } 2>/dev/null | cut -d' ' -f1; } # sha256sum: Linux; shasum: macOS
fetch() { # url sha256 destination; a partial download resumes on the next run
  [ "$(sha "$3")" = "$2" ] && return
  log "downloading ${3##*/}"
  curl -sSL --fail -C - -o "$3.part" "$1" 2>>"$home/log" || fail "could not download ${3##*/}"
  if [ "$(sha "$3.part")" != "$2" ]; then rm "$3.part"; fail "${3##*/} did not match its checksum"; fi
  mv "$3.part" "$3"
}

# Our own uv, not the machine's: the pinned version is what picks the exact Python build.
if [ "$("$home/bin/uv" --version 2>/dev/null | cut -d' ' -f2)" != "$uv_version" ]; then
  rm -f "$home/bin/uv.tar.gz"
  fetch "$uv_url" "$uv_sha" "$home/bin/uv.tar.gz"
  tar -xzf "$home/bin/uv.tar.gz" -C "$home/bin" --strip-components 1 && rm "$home/bin/uv.tar.gz" || fail "could not unpack uv"
fi

# UV_NO_CONFIG: a uv.toml or pyproject.toml in the working directory or above (a user's project,
# if this is ever started from one) would otherwise steer the index or the Python download.
export UV_PYTHON_INSTALL_DIR=$home/python UV_NO_CACHE=1 UV_PYTHON_PREFERENCE=only-managed UV_NO_CONFIG=1
if [ "$(cat "$home/installed" 2>/dev/null)" != "$stamp" ] || ! "$home/venv/bin/python" -I -c 'import kokoro_onnx, sounddevice, soundfile' 2>/dev/null; then
  log "creating Python $python_version env"
  "$home/bin/uv" venv -q --clear --python $python_version "$home/venv" >>"$home/log" 2>&1 &&
    VIRTUAL_ENV=$home/venv "$home/bin/uv" pip install -q --require-hashes -r "$here/requirements.txt" >>"$home/log" 2>&1 ||
    fail "could not create the Python environment"
fi

fetch "$models_url/kokoro-v1.0.onnx" $model_sha "$home/models/kokoro-v1.0.onnx"
fetch "$models_url/voices-v1.0.bin" $voices_sha "$home/models/voices-v1.0.bin"

echo "$stamp" >"$home/installed"
rm -f "$home/install-failed"
log "done: Kokoro voice ready"
notice "The voice is ready."
