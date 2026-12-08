---
name: tts
description: Stops what is being read aloud and shows the speech level; "all", "important" or "off" sets the level; "volume 30" sets the volume in percent; "again" re-reads the last reply; "speed 1.2" sets the speaking speed.
argument-hint: "[all | important | off | again | volume 1-100 | speed 0.5-2]"
disable-model-invocation: true
allowed-tools: Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/tts.sh" command:*)
---

!`bash "${CLAUDE_PLUGIN_ROOT}/scripts/tts.sh" command "${CLAUDE_PLUGIN_DATA}" ${CLAUDE_SESSION_ID} $ARGUMENTS`

Reply with only the line above, nothing else.
