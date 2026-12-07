---
name: tts
description: Turns reading Claude's replies aloud on or off; with a number, sets the volume in percent; with "again", re-reads the last reply; with "speed 1.2", sets the speaking speed.
argument-hint: "[again | volume 1-100 | speed 0.5-2]"
disable-model-invocation: true
allowed-tools: Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/tts.sh" command:*)
---

!`bash "${CLAUDE_PLUGIN_ROOT}/scripts/tts.sh" command ${CLAUDE_SESSION_ID} $ARGUMENTS`

Reply with only the line above, nothing else.
