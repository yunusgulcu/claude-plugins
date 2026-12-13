# Changelog

## 0.1.1 - 2026-12-12

Claude no longer assumes every todo belongs on the later list. "Add it to later" still puts an item here.

## 0.1.0 - 2026-12-10

First release: one later list shared by every session. Add with `/later <item>`, with an optional date ("in a week", "tomorrow", "on friday", "2027-01-05"), or ask Claude to add, reword, redate or triage items. A dated item stays hidden until its day, then shows a reminder when a session starts. An item can wait on another: `after #3` keeps it hidden until item 3 is done. The list never enters Claude's context unless you ask for it or pick an item with `/later do N`.
