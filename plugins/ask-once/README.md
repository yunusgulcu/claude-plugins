# ask-once

Claude asks before it runs `ssh`, `scp`, `rsync` and the like, and your yes covers the next ones too, until five minutes pass without one. A session that never needs a remote host never reaches one by accident, and a session that does asks you once per stretch of work instead of on every command.

Claude Code has no such setting of its own: a permission rule either asks every time or, after "don't ask again", never asks in that project.

## Install

```Shell
claude plugin marketplace add yunusgulcu/claude-plugins
claude plugin install ask-once@yunusgulcu
```

## Use

The first listed command of a session shows Claude Code's usual permission prompt, with a line from ask-once saying what a yes covers. In auto mode the prompt shows Claude Code's own line about the classifier instead; the yes works the same.

| You answer | What happens                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------- |
| Yes        | The command runs. Listed commands then run without this prompt until the minutes pass without one. |
| No         | The command doesn't run and the next one asks again.                                           |

Each listed command that runs restarts the count, and a long one counts from when it ends. Resuming or clearing the conversation starts over: the next listed command asks.

For long work that returns to a host less often than the minutes allow, switch the asking off yourself:

| You type        | What happens                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------- |
| `/ask-once off` | Listed commands run without this prompt until the conversation ends, or is resumed or cleared.    |
| `/ask-once on`  | The next listed command asks again.                                                               |
| `/ask-once`     | Says whether it is on or off.                                                                     |

It runs at once, also while Claude is mid-turn. Off is never saved: every conversation starts with the asking on.

A yes, or off, only lifts this plugin's prompt. Your own permission rules, and auto mode's check, still decide about each command afterwards.

## Options

Set them when you install, or later under `/config`.

| Option              | Default                                                      | What it does                                                             |
| ------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Commands            | `ssh scp sftp rsync ssh-copy-id sshpass autossh mosh sshfs`  | Command names that ask first, separated by spaces.                       |
| Minutes a yes lasts | `5`                                                          | Minutes without a listed command before the next one asks again. `0`: a yes lasts until the conversation ends or is swapped. |

`/ask-once off` is not an option: it holds for one conversation and is typed in it.

The list takes command names, so anything you want asked about once per stretch fits: `kubectl`, `terraform`, `psql`.

## What it catches and what it doesn't

It is for accidents, not for stopping an agent that is set on getting around it.

- A listed command is caught where the shell would run it: at the start of a line, after `&&`, `;` or a pipe, inside `$( )`, after `sudo`, `env`, `timeout`, `xargs` or `VAR=value`, inside `bash -c "..."`, and as the program in a Python or Node `["ssh", ...]` call.
- A mention is left alone: `grep ssh notes.md`, `ls ~/.ssh`, `git commit -m "ssh: fix"`.
- A quoted phrase that starts with a listed name, like `grep "ssh host" notes.md`, asks although nothing would run.
- A command that reaches the same host another way is not caught: a script that calls `ssh` itself, `docker -H ssh://host`, `ansible`, `git push` over ssh.
- Where nobody can answer a prompt, as under `claude -p`, a listed command is refused.
- The yes, and off, are kept for the conversation as a whole: a subagent's listed command runs under them too.
- Only you switch it off: `/ask-once off` counts when it is typed at the prompt in the terminal. Claude has no tool that does it, and the same text in a Bash command, a file, a script, `claude -p`, another plugin or Remote Control changes nothing.

## Privacy

Nothing is stored and nothing leaves your machine. The plugin reads each Bash command Claude is about to run, in memory, to see whether it starts a listed one.
