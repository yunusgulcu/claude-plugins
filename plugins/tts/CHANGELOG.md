# Changelog

## 0.1.1 - 2026-12-07

Security: the player no longer runs from your project folder, where a planted `libportaudio.dylib` would have been loaded and run on every spoken reply; setup also ignores uv config files. uv is raised from 0.9.18 to 0.13.13, which clears three published advisories. Stored reply text is readable only by you. Updating sets the voice up again once (packages only, the model is kept).

## 0.1.0 - 2026-12-07

First release: replies read aloud with the Kokoro voice, `/tts` for on/off, volume, speed and `again`.
