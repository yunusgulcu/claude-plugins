# watch-video

Give Claude a video link or file and ask about it: a summary, the bug someone recorded, the requirements in a walkthrough. The plugin takes a screenshot each time the screen changes, puts what was said next to it, and Claude reads that.

## Install

```Shell
claude plugin marketplace add yunusgulcu/claude-plugins
claude plugin install watch-video@yunusgulcu
```

It needs [uv](https://docs.astral.sh/uv/) and [ffmpeg](https://ffmpeg.org), and [yt-dlp](https://github.com/yt-dlp/yt-dlp) for links. Claude offers to install what is missing.

## Use

Ask in your own words:

- "Watch this and list what they want changed: https://www.loom.com/share/..."
- "What goes wrong in ~/recordings/checkout.mp4?"

The screenshots and a `storyboard.md` land in `watch-video/<name>/` in your project. The folder keeps itself out of git; delete it when you are done.

## Limits

- Speech comes from the video's subtitles, or from an SRT or VTT file you give. The plugin does not transcribe sound itself.
- A screen shown for less than half a second can be missed.
- It is made for screen recordings. Film and camera footage gives a screenshot every two seconds.

## Privacy

The video is taken apart on your computer. Claude then opens screenshots and the transcript, so what they show goes to Anthropic like anything else in the conversation. Check a recording for customer data before you share it.
