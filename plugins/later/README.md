# later

One list of things you've put off, shared by every Claude Code session and every folder, with reminders that stay hidden until their day. Claude never sees the stored list unless you ask it to work with the list or pick an item, so sessions don't start with a backlog in their context.

## Install

```Shell
claude plugin marketplace add yunusgulcu/claude-plugins
claude plugin install later@yunusgulcu
```

## Use

| Command                                  | What it does                                                  |
| ---------------------------------------- | ------------------------------------------------------------- |
| `/later follow up on it in a week`       | Adds an item, dated a week from today.                        |
| `/later`                                 | Shows what's open, and how many items wait for a later day.   |
| `/later all`                             | Shows everything, waiting items included.                     |
| `/later do 3`                            | Sends item 3 to Claude as your next message.                  |
| `/later done 3`                          | Removes item 3.                                               |
| `/later task B after #3`                 | Adds an item that stays hidden until item 3 is done.          |

An item linked with `after #3` stays hidden until you mark item 3 done, then `/later done 3` shows it as open. A date and a link can go together; the item opens once both are met.

Dates you can type: `in 3 days`, `in a week`, `two weeks from now`, `2w`, `tomorrow`, `next week`, `next month`, `on friday`, `2027-01-05`. An item with no date is open right away and never reminds; a dated one stays hidden until its day, then a session that starts shows a reminder until you remove it.

Only you see what `/later` prints. Claude sees only the `/later` line you typed, in that session. `/later` saves your words as typed and understands only a date phrase and `after #N`; it can't tell what "this" or "that task" means. To have Claude write the item from the conversation, so it still makes sense weeks later, ask in your own words: "put following up on this on my later list for next week". Claude can also list, reword, redate and remove items when you ask it to triage the list.

"Add it to later" puts an item here; a todo goes here only if you say so.

Each item keeps the folder and session it was added from, and `/later do` passes both to Claude so it can find the original context.

## Privacy

The list stays on your machine, in Claude Code's storage for this plugin. Nothing is sent anywhere except the items you pick or ask Claude about, which go to Claude like anything else you type.
